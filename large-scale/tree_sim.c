// tree_sim.c
// Compile: gcc -O3 -march=native -std=c11 tree_sim.c -lm -o tree_sim
//
// Simulate tree growth (no graphics), maintain IDs for:
//   - Dewey
//   - BitFlip
//   - Token
// Track running maximum ID "weight" over time and emit CSV.
//
// Growth models supported:
//   - random
//   - preferential   (Preferential Attachment; weight = degree = children+1)
//   - expfitness     (Exponential fitness; weight = per-node Exp(lambda) sampled lazily)
//
// Output (stdout CSV):
//   iter,max_dewey,max_bitflip,max_token
//
// Flags:
//   --n N              number of nodes including root
//   --growth NAME      random|preferential|expfitness
//   --sample K         print every K nodes (default 1000; ignored if --log2_steps>0)
//   --log2_steps M     geometric sampling at 2^(1/M): M=1 => powers of 2, M=10 => 10 pts per octave
//   --encoded          use Elias omega lengths for Dewey/Token; BitFlip uses omega-from-bitlength (approx)
//   --lambda L         expfitness rate lambda (default 1.0)
//   --seed U64         seed (default 1)
//   --lifetime L       node lifetime in iterations (0 = infinite, default)

#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <inttypes.h>

static void die(const char* msg) { fprintf(stderr, "error: %s\n", msg); exit(1); }

// ---------------- RNG (splitmix64) ----------------
typedef struct { uint64_t s; } rng64_t;

static inline uint64_t splitmix64_next(rng64_t* r) {
  uint64_t z = (r->s += 0x9e3779b97f4a7c15ULL);
  z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
  return z ^ (z >> 31);
}

static inline double rng_u01(rng64_t* r) {
  return (splitmix64_next(r) >> 11) * (1.0 / 9007199254740992.0); // 2^53
}

static inline double rng_uniform(rng64_t* r, double a, double b) {
  return a + (b - a) * rng_u01(r);
}

static inline double exp_sample(rng64_t* r, double lambda) {
  double u = rng_u01(r);
  if (u < 1e-12) u = 1e-12;
  return -log(u) / lambda;
}

// ---------------- bitlength + Elias omega helpers ----------------
static inline uint32_t bitlen_u32(uint32_t x) {
  if (x == 0) return 1;
  return 32u - (uint32_t)__builtin_clz(x);
}

static inline uint32_t bitlen_u64(uint64_t x) {
  if (x == 0) return 1;
  return 64u - (uint32_t)__builtin_clzll(x);
}

static inline uint32_t elias_omega_len_u64(uint64_t n) {
  if (n == 0) return 0;
  if (n == 1) return 1;
  uint32_t len = 1;
  while (n > 1) {
    uint32_t bl = bitlen_u64(n);
    len += bl;
    n = (uint64_t)bl - 1;
  }
  return len;
}

// Exact omega length given only bitlength bl = bitlen(n) for n>=1.
static inline uint32_t elias_omega_len_from_bitlen(uint32_t bl) {
  if (bl == 0) return 0;
  if (bl == 1) return 1;
  uint32_t len = 1;
  uint64_t n = bl;
  while (1) {
    len += (uint32_t)n;
    if (n <= 1) break;
    n = bitlen_u64(n) - 1;
  }
  return len;
}

// ---------------- Fenwick tree over double weights ----------------
typedef struct { size_t n; double* bit; } fenwick_t;

static fenwick_t fenwick_make(size_t n) {
  fenwick_t f = { n, (double*)calloc(n + 1, sizeof(double)) };
  if (!f.bit) die("fenwick alloc failed");
  return f;
}

static inline void fenwick_add(fenwick_t* f, size_t idx0, double delta) {
  size_t i = idx0 + 1;
  while (i <= f->n) { f->bit[i] += delta; i += i & (~i + 1); }
}

static inline double fenwick_sum_prefix(const fenwick_t* f, size_t idx0) {
  size_t i = idx0 + 1; double s = 0.0;
  while (i) { s += f->bit[i]; i &= (i - 1); }
  return s;
}

static inline double fenwick_sum_all(const fenwick_t* f, size_t count) {
  if (count == 0) return 0.0;
  return fenwick_sum_prefix(f, count - 1);
}

static size_t fenwick_lower_bound(const fenwick_t* f, size_t count, double target) {
  size_t idx = 0;
  size_t bitmask = 1;
  while (bitmask << 1 <= f->n) bitmask <<= 1;

  double cur = 0.0;
  for (; bitmask; bitmask >>= 1) {
    size_t next = idx + bitmask;
    if (next <= count && (cur + f->bit[next]) < target) {
      cur += f->bit[next];
      idx = next;
    }
  }
  size_t res = idx;
  if (res >= count) res = count - 1;
  return res;
}

// ---------------- Strategy states (minimal) ----------------
typedef struct {
  uint32_t parts_len;
  uint64_t sum_parts;
} dewey_state_t;

typedef struct {
  uint32_t strlen_id;
  uint8_t last_bit;
  uint8_t flips_par;
} bitflip_state_t;

typedef struct {
  uint32_t tok_len;
  uint32_t last_h;
  uint64_t sum_tokens;
} token_state_t;

static inline uint64_t dewey_weight(const dewey_state_t* s, int encoded) {
  return encoded ? (uint64_t)elias_omega_len_u64(s->parts_len) + s->sum_parts
                 : s->sum_parts;
}

static inline uint64_t bitflip_weight(const bitflip_state_t* s, int encoded) {
  return encoded ? (uint64_t)elias_omega_len_from_bitlen(s->strlen_id)
                 : (uint64_t)s->strlen_id;
}

static inline uint64_t token_weight(const token_state_t* s, int encoded) {
  return encoded ? (uint64_t)elias_omega_len_u64(s->tok_len) + s->sum_tokens
                 : s->sum_tokens;
}

static inline dewey_state_t dewey_child(const dewey_state_t* p, uint32_t child_index, int encoded) {
  dewey_state_t c = *p;
  c.parts_len = p->parts_len + 1;
  c.sum_parts = p->sum_parts + (encoded ? elias_omega_len_u64((uint64_t)child_index + 1)
                                        : bitlen_u32(child_index));
  return c;
}

static inline bitflip_state_t bitflip_child(const bitflip_state_t* p, uint32_t child_index) {
  bitflip_state_t c;
  if (p->strlen_id == 1 && p->last_bit == 0 && p->flips_par == 0) {
    c.strlen_id = child_index + 1;
    c.last_bit = 1;
    c.flips_par = 0;
    return c;
  }
  uint8_t appended_bit = (p->flips_par == 0) ? 0 : 1;
  uint8_t new_par = p->flips_par;
  if (p->last_bit != appended_bit) new_par ^= 1;

  c.strlen_id = p->strlen_id + (child_index + 1);
  c.last_bit = appended_bit;
  c.flips_par = new_par;
  return c;
}

static inline token_state_t token_child(const token_state_t* p, uint32_t child_index, int encoded) {
  token_state_t c = *p;
  if (child_index == 0) {
    uint32_t oldh = p->last_h, newh = oldh + 1;
    c.last_h = newh;
    if (!encoded) {
      c.sum_tokens = p->sum_tokens - bitlen_u32(oldh) + bitlen_u32(newh);
    } else {
      c.sum_tokens = p->sum_tokens
        - elias_omega_len_u64((uint64_t)oldh + 1)
        + elias_omega_len_u64((uint64_t)newh + 1);
    }
  } else {
    c.tok_len = p->tok_len + 1;
    c.last_h = 0;
    if (!encoded) {
      c.sum_tokens = p->sum_tokens + bitlen_u32(child_index) + bitlen_u32(0);
    } else {
      c.sum_tokens = p->sum_tokens
        + elias_omega_len_u64((uint64_t)child_index + 1)
        + elias_omega_len_u64(1);
    }
  }
  return c;
}

// ---------------- Growth models ----------------
typedef enum { G_RANDOM, G_PREFERENTIAL, G_EXPFITNESS } growth_t;

static growth_t parse_growth(const char* s) {
  if (!strcmp(s, "random")) return G_RANDOM;
  if (!strcmp(s, "preferential")) return G_PREFERENTIAL;
  if (!strcmp(s, "expfitness")) return G_EXPFITNESS;
  die("unknown --growth (use random|preferential|expfitness)");
  return G_RANDOM;
}

// ---------------- Simulation ----------------
typedef struct {
  size_t n_target;
  size_t sample;         // linear sample stride (ignored if log2_steps>0)
  uint32_t log2_steps;   // 0 => disabled, else geometric sampling at 2^(1/log2_steps)
  int encoded;
  growth_t growth;
  double lambda;
  size_t lifetime;       // node lifetime in iterations (0 = infinite)
  rng64_t rng;

  uint32_t* child_count;
  double* fitness;
  dewey_state_t* dewey;
  bitflip_state_t* bitflip;
  token_state_t* token;
  size_t* birth_iter;    // iteration when node was created
  uint8_t* alive;        // 1 if node is alive, 0 if removed

  fenwick_t fw_pref;
  fenwick_t fw_fit;
} sim_t;

static inline void maybe_set_fitness(sim_t* S, size_t idx) {
  if (!isnan(S->fitness[idx])) return;
  S->fitness[idx] = fmax(1e-12, exp_sample(&S->rng, S->lambda));
}

static size_t choose_parent(sim_t* S, size_t count, size_t current_iter) {
  if (S->growth == G_RANDOM) {
    // Keep trying until we find an alive node
    for (int attempt = 0; attempt < 1000; attempt++) {
      size_t idx = (size_t)(splitmix64_next(&S->rng) % count);
      if (S->alive[idx]) return idx;
    }
    // Fallback: linear search for alive node
    for (size_t i = 0; i < count; i++) {
      if (S->alive[i]) return i;
    }
    die("no alive nodes found");
  } else if (S->growth == G_PREFERENTIAL) {
    double total = fenwick_sum_all(&S->fw_pref, count);
    if (total <= 0.0) die("no alive nodes with positive weight");
    double r = rng_uniform(&S->rng, 0.0, total);
    if (r <= 0.0) r = 1e-12;
    size_t idx = fenwick_lower_bound(&S->fw_pref, count, r);
    // Ensure we got an alive node
    while (!S->alive[idx] && idx < count - 1) idx++;
    if (!S->alive[idx]) die("failed to find alive node");
    return idx;
  } else {
    double total = fenwick_sum_all(&S->fw_fit, count);
    if (total <= 0.0) die("no alive nodes with positive weight");
    double r = rng_uniform(&S->rng, 0.0, total);
    if (r <= 0.0) r = 1e-12;
    size_t idx = fenwick_lower_bound(&S->fw_fit, count, r);
    // Ensure we got an alive node
    while (!S->alive[idx] && idx < count - 1) idx++;
    if (!S->alive[idx]) die("failed to find alive node");
    return idx;
  }
  return 0;
}

static void remove_node(sim_t* S, size_t idx) {
  if (!S->alive[idx]) return;
  
  S->alive[idx] = 0;
  
  // Remove from Fenwick trees by subtracting weights
  double pref_weight = (double)(S->child_count[idx] + 1);
  fenwick_add(&S->fw_pref, idx, -pref_weight);
  
  if (S->growth == G_EXPFITNESS && !isnan(S->fitness[idx])) {
    fenwick_add(&S->fw_fit, idx, -S->fitness[idx]);
  }
}

static void sim_init(sim_t* S) {
  const size_t N = S->n_target;
  S->child_count = (uint32_t*)calloc(N, sizeof(uint32_t));
  S->fitness     = (double*)malloc(N * sizeof(double));
  S->dewey       = (dewey_state_t*)malloc(N * sizeof(dewey_state_t));
  S->bitflip     = (bitflip_state_t*)malloc(N * sizeof(bitflip_state_t));
  S->token       = (token_state_t*)malloc(N * sizeof(token_state_t));
  S->birth_iter  = (size_t*)calloc(N, sizeof(size_t));
  S->alive       = (uint8_t*)malloc(N * sizeof(uint8_t));
  if (!S->child_count || !S->fitness || !S->dewey || !S->bitflip || !S->token || !S->birth_iter || !S->alive) 
    die("alloc failed");
  
  for (size_t i = 0; i < N; i++) {
    S->fitness[i] = NAN;
    S->alive[i] = 1;
  }

  S->fw_pref = fenwick_make(N);
  S->fw_fit  = fenwick_make(N);

  S->dewey[0].parts_len = 1;
  S->dewey[0].sum_parts = S->encoded ? elias_omega_len_u64(1) : bitlen_u32(0);

  S->bitflip[0].strlen_id = 1;
  S->bitflip[0].last_bit = 0;
  S->bitflip[0].flips_par = 0;

  S->token[0].tok_len = 1;
  S->token[0].last_h = 0;
  S->token[0].sum_tokens = S->encoded ? (uint64_t)(elias_omega_len_u64(1) + elias_omega_len_u64(1))
                                      : (uint64_t)(bitlen_u32(0) + bitlen_u32(0));

  S->birth_iter[0] = 0;

  fenwick_add(&S->fw_pref, 0, 1.0);

  maybe_set_fitness(S, 0);
  fenwick_add(&S->fw_fit, 0, S->fitness[0]);
}

static inline size_t next_geometric_sample(size_t current, double ratio) {
  // next = ceil(current * ratio), but ensure strictly increases
  double x = (double)current * ratio;
  size_t next = (size_t)ceil(x - 1e-12);
  if (next <= current) next = current + 1;
  return next;
}

static void sim_run(sim_t* S) {
  const size_t N = S->n_target;

  // Sampling mode
  size_t linear_sample = (S->sample == 0 ? 1000 : S->sample);
  double ratio = 0.0;
  size_t next_emit = 0;

  if (S->log2_steps > 0) {
    ratio = pow(2.0, 1.0 / (double)S->log2_steps);
    next_emit = 1; // we will emit at 1, then advance
  }

  uint64_t maxD = dewey_weight(&S->dewey[0], S->encoded);
  uint64_t maxB = bitflip_weight(&S->bitflip[0], S->encoded);
  uint64_t maxT = token_weight(&S->token[0], S->encoded);

  printf("iter,max_dewey,max_bitflip,max_token\n");
  printf("%zu,%" PRIu64 ",%" PRIu64 ",%" PRIu64 "\n", (size_t)1, maxD, maxB, maxT);

  if (S->log2_steps > 0) {
    next_emit = next_geometric_sample(next_emit, ratio);
  }

  for (size_t i = 1; i < N; i++) {
    size_t current_iter = i;
    
    // Remove nodes that have exceeded their lifetime
    if (S->lifetime > 0) {
      for (size_t j = 0; j < i; j++) {
        if (S->alive[j] && (current_iter - S->birth_iter[j]) >= S->lifetime) {
          remove_node(S, j);
        }
      }
    }
    
    size_t count = i;
    size_t p = choose_parent(S, count, current_iter);
    uint32_t child_idx = S->child_count[p]++;

    fenwick_add(&S->fw_pref, p, 1.0);
    fenwick_add(&S->fw_pref, i, 1.0);

    maybe_set_fitness(S, p);
    maybe_set_fitness(S, i);
    fenwick_add(&S->fw_fit, i, S->fitness[i]);

    S->dewey[i]   = dewey_child(&S->dewey[p], child_idx, S->encoded);
    S->bitflip[i] = bitflip_child(&S->bitflip[p], child_idx);
    S->token[i]   = token_child(&S->token[p], child_idx, S->encoded);
    S->birth_iter[i] = current_iter;

    uint64_t wd = dewey_weight(&S->dewey[i], S->encoded);
    uint64_t wb = bitflip_weight(&S->bitflip[i], S->encoded);
    uint64_t wt = token_weight(&S->token[i], S->encoded);
    if (wd > maxD) maxD = wd;
    if (wb > maxB) maxB = wb;
    if (wt > maxT) maxT = wt;

    size_t iter = i + 1;

    if (S->log2_steps > 0) {
      if (iter >= next_emit || iter == N) {
        printf("%zu,%" PRIu64 ",%" PRIu64 ",%" PRIu64 "\n", iter, maxD, maxB, maxT);
        while (next_emit <= iter) next_emit = next_geometric_sample(next_emit, ratio);
      }
    } else {
      if (iter % linear_sample == 0 || iter == N) {
        printf("%zu,%" PRIu64 ",%" PRIu64 ",%" PRIu64 "\n", iter, maxD, maxB, maxT);
      }
    }
  }
}

// ---------------- CLI ----------------
static void usage_and_exit(void) {
  fprintf(stderr,
    "Usage: tree_sim --n N --growth NAME [--sample K] [--log2_steps M] [--encoded] [--lambda L] [--seed U64] [--lifetime L]\n"
    "  --growth: random|preferential|expfitness\n"
    "  --log2_steps M: sample at 2^(1/M) (M=1 => powers of 2; M=10 => 10 points per octave)\n"
    "  --lifetime L: node lifetime in iterations (0 = infinite, default)\n");
  exit(2);
}

int main(int argc, char** argv) {
  sim_t S;
  memset(&S, 0, sizeof(S));
  S.n_target = 0;
  S.sample = 1000;
  S.log2_steps = 0;
  S.encoded = 0;
  S.growth = G_RANDOM;
  S.lambda = 1.0;
  S.lifetime = 0;  // 0 = infinite lifetime
  S.rng.s = 1;

  for (int i = 1; i < argc; i++) {
    const char* a = argv[i];
    if (!strcmp(a, "--n") && i + 1 < argc) {
      S.n_target = (size_t)strtoull(argv[++i], NULL, 10);
    } else if (!strcmp(a, "--growth") && i + 1 < argc) {
      S.growth = parse_growth(argv[++i]);
    } else if (!strcmp(a, "--sample") && i + 1 < argc) {
      S.sample = (size_t)strtoull(argv[++i], NULL, 10);
    } else if (!strcmp(a, "--log2_steps") && i + 1 < argc) {
      S.log2_steps = (uint32_t)strtoul(argv[++i], NULL, 10);
    } else if (!strcmp(a, "--encoded")) {
      S.encoded = 1;
    } else if (!strcmp(a, "--lambda") && i + 1 < argc) {
      S.lambda = strtod(argv[++i], NULL);
      if (S.lambda <= 0.0) S.lambda = 1.0;
    } else if (!strcmp(a, "--seed") && i + 1 < argc) {
      S.rng.s = (uint64_t)strtoull(argv[++i], NULL, 10);
      if (S.rng.s == 0) S.rng.s = 1;
    } else if (!strcmp(a, "--lifetime") && i + 1 < argc) {
      S.lifetime = (size_t)strtoull(argv[++i], NULL, 10);
    } else if (!strcmp(a, "--help")) {
      usage_and_exit();
    } else {
      usage_and_exit();
    }
  }

  if (S.n_target < 1) die("--n must be >= 1");

  sim_init(&S);
  sim_run(&S);
  return 0;
}