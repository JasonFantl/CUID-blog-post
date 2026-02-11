#!/usr/bin/env python3
"""
batch_runs.py

Runs tree_sim (the C program) many times with different seeds and writes
long-form CSVs for later plotting.

For each growth model, writes a separate file:
  out_random.csv
  out_preferential.csv
  out_expfiness.csv

Each output row is:
  run,strategy,nodes,max_id

Where:
  - run: 0..(runs-1)
  - strategy: Dewey | BitFlip | Token
  - nodes: node count at that sample (matches tree_sim "iter")
  - max_id: running max ID weight at that nodes value

Defaults:
  - 1000 runs
  - 1,000,000 nodes per run
  - geometric sampling at 2^(1/16): tree_sim --log2_steps 16
  - encoded mode OFF unless --encoded is passed

Example:
  python3 batch_runs.py --exe ./tree_sim --outdir ./data --encoded
"""

import argparse
import csv
import os
import subprocess
from typing import Iterable, Tuple


def run_tree_sim(
    exe: str,
    n: int,
    growth: str,
    seed: int,
    encoded: bool,
    lam: float,
    log2_steps: int,
) -> Iterable[Tuple[int, int, int, int]]:
    """
    Yields tuples: (nodes, max_dewey, max_bitflip, max_token)
    Reads from tree_sim stdout (CSV).
    """
    cmd = [
        exe, "--n", str(n),
        "--growth", growth,
        "--log2_steps", str(log2_steps),
        "--seed", str(seed),
    ]
    if encoded:
        cmd.append("--encoded")
    if growth == "expfitness":
        cmd += ["--lambda", str(lam)]

    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)

    assert p.stdout is not None
    assert p.stderr is not None

    header = p.stdout.readline()
    if not header:
        err = p.stderr.read()
        raise RuntimeError(f"tree_sim produced no output. stderr:\n{err}")

    header = header.strip()
    if header != "iter,max_dewey,max_bitflip,max_token":
        err = p.stderr.read()
        raise RuntimeError(f"Unexpected header from tree_sim: {header}\nstderr:\n{err}")

    for line in p.stdout:
        line = line.strip()
        if not line:
            continue
        parts = line.split(",")
        if len(parts) != 4:
            continue
        nodes = int(parts[0])
        md = int(parts[1])
        mb = int(parts[2])
        mt = int(parts[3])
        yield (nodes, md, mb, mt)

    rc = p.wait()
    if rc != 0:
        err = p.stderr.read()
        raise RuntimeError(f"tree_sim exited with code {rc}. stderr:\n{err}")


def write_growth_file(
    exe: str,
    outpath: str,
    growth: str,
    runs: int,
    n: int,
    seed0: int,
    encoded: bool,
    lam: float,
    log2_steps: int,
) -> None:
    os.makedirs(os.path.dirname(outpath) or ".", exist_ok=True)

    with open(outpath, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["run", "strategy", "nodes", "max_id"])

        for r in range(runs):
            seed = seed0 + r
            for nodes, md, mb, mt in run_tree_sim(
                exe=exe,
                n=n,
                growth=growth,
                seed=seed,
                encoded=encoded,
                lam=lam,
                log2_steps=log2_steps,
            ):
                w.writerow([r, "Dewey", nodes, md])
                w.writerow([r, "BitFlip", nodes, mb])
                w.writerow([r, "Token", nodes, mt])

            if (r + 1) % 10 == 0:
                f.flush()
                os.fsync(f.fileno())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--exe", required=True, help="Path to compiled tree_sim executable (e.g., ./tree_sim)")
    ap.add_argument("--outdir", default=".", help="Directory to write output CSVs")
    ap.add_argument("--runs", type=int, default=1000, help="Number of runs (default 1000)")
    ap.add_argument("--nodes", type=int, default=1_000_000, help="Nodes per run (default 1,000,000)")
    ap.add_argument("--seed0", type=int, default=1, help="First seed (default 1); run r uses seed0+r")
    ap.add_argument("--encoded", action="store_true", help="Pass --encoded to tree_sim")
    ap.add_argument("--lambda_", type=float, default=1.0, help="Lambda for expfitness (default 1.0)")
    ap.add_argument("--log2_steps", type=int, default=16, help="tree_sim --log2_steps value (default 16)")
    args = ap.parse_args()

    exe = args.exe
    if not os.path.exists(exe) or not os.access(exe, os.X_OK):
        raise SystemExit(f"--exe not found or not executable: {exe}")

    outdir = args.outdir
    os.makedirs(outdir, exist_ok=True)

    growths = [
        ("random", "out_random.csv"),
        ("preferential", "out_preferential.csv"),
        ("expfitness", "out_expfiness.csv"),
    ]

    for growth, fname in growths:
        outpath = os.path.join(outdir, fname)
        write_growth_file(
            exe=exe,
            outpath=outpath,
            growth=growth,
            runs=args.runs,
            n=args.nodes,
            seed0=args.seed0,
            encoded=args.encoded,
            lam=args.lambda_,
            log2_steps=args.log2_steps,
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
