#!/usr/bin/env python3
"""
quick_plot.py

Colored-per-run spaghetti only:
- ALL strategies on same axis, log-x
- Each run keeps strategy color
- No medians/bands
- Uses very low alpha + interleaved draw order
- Tries additive/lighten blending (screen) if supported

Input CSV:
  run,strategy,nodes,max_id
"""

import argparse
import csv
import os
import sys
from collections import defaultdict
import numpy as np

import matplotlib.pyplot as plt
from matplotlib.ticker import FixedLocator, FuncFormatter
from matplotlib.patches import Patch

COLORS = {
    "Dewey":   "tab:blue",
    "BitFlip": "tab:red",
    "Token":   "tab:green",
}
STRATS = ["Dewey", "BitFlip", "Token"]


def try_set_blend_mode(line, mode: str) -> None:
    # Matplotlib >=3.6 (varies by backend) may support this attribute.
    try:
        line.set_blend_mode(mode)  # e.g. "screen", "lighten"
    except Exception:
        pass


def load_data(csv_path, max_runs, progress_every):
    """Load data from CSV file."""
    data = {s: defaultdict(lambda: ([], [])) for s in STRATS}
    
    total_bytes = os.path.getsize(csv_path)
    line_count = 0

    print(f"Reading CSV: {csv_path}  ({total_bytes/1e6:.1f} MB)")
    sys.stdout.flush()

    with open(csv_path, "r", newline="") as f:
        r = csv.reader(f)
        header = next(r, None)
        if header != ["run", "strategy", "nodes", "max_id"]:
            raise RuntimeError(f"Unexpected header: {header}")

        for row in r:
            line_count += 1
            if line_count % progress_every == 0:
                try:
                    pct = 100.0 * f.tell() / total_bytes
                except OSError:
                    pct = 0.0
                print(f"  read {line_count:,} lines ({pct:5.1f}%)")
                sys.stdout.flush()

            if len(row) != 4:
                continue

            run = int(row[0])
            strat = row[1]
            if strat not in data:
                continue
            if max_runs is not None and run >= max_runs:
                continue

            nodes = int(row[2])
            val = float(row[3])
            xs, ys = data[strat][run]
            xs.append(nodes)
            ys.append(val)

    print(f"Finished reading CSV ({line_count:,} lines)")
    sys.stdout.flush()
    
    return data


def plot_growth_model(ax, data, alpha, lw, blend, growth_name):
    """Plot data for a single growth model on the given axis."""
    # Interleave draw order by run, so one strategy isn't consistently drawn last.
    runs = sorted(set().union(*[set(data[s].keys()) for s in STRATS]))

    for run in runs:
        for strat in STRATS:
            xs, ys = data[strat].get(run, (None, None))
            if not xs:
                continue
            line, = ax.plot(xs, ys, color=COLORS[strat], alpha=alpha, linewidth=lw)
            if blend != "none":
                try_set_blend_mode(line, blend)

    ax.set_xscale("log")
    ax.set_xlabel("Number of Nodes (log scale)")
    ax.set_ylabel("Max ID Length (bits)")
    ax.set_title(growth_name)

    # Compute powers of 2 within data range
    xmin, xmax = ax.get_xlim()
    kmin = 0
    kmax = int(np.ceil(np.log2(xmax))) - 1

    # --- Major ticks: every OTHER power of 2 ---
    # Start from an even power if kmin is odd, or keep kmin if it's even
    k_start = kmin if kmin % 2 == 0 else kmin + 1
    major_ticks = [2 ** k for k in range(k_start, kmax + 1, 2)]
    ax.xaxis.set_major_locator(FixedLocator(major_ticks))
    ax.xaxis.set_major_formatter(
        FuncFormatter(lambda x, _: f"$2^{{{int(np.log2(x))}}}$")
    )

    # --- Minor ticks: all powers of 2 (for gridlines) ---
    all_powers_ticks = [2 ** k for k in range(kmin, kmax + 1)]
    minor_ticks = []
    for k in range(kmin, kmax+1):
        base = 2 ** k
        for i in range(1, 16):
            minor_ticks.append(base * i / 16)
    ax.xaxis.set_minor_locator(FixedLocator(minor_ticks))
    ax.tick_params(axis="x", which="minor", labelbottom=False)

    ax.grid(True, which="major", axis="x", alpha=0.30, linewidth=0.8)
    ax.grid(True, which="minor", axis="x", alpha=0.10, linewidth=0.5)
    ax.grid(True, which="major", axis="y", alpha=0.30)

    # Remove top/right spines for cleaner look
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv_random", required=True, help="CSV for Random growth")
    ap.add_argument("--csv_preferential", required=True, help="CSV for Preferential growth")
    ap.add_argument("--csv_fitness", required=True, help="CSV for Fitness growth")
    ap.add_argument("--out", required=True)
    ap.add_argument("--max_runs", type=int, default=None, help="Cap runs plotted (e.g. 100)")
    ap.add_argument("--dpi", type=int, default=150)
    ap.add_argument("--progress_every", type=int, default=5_000_000)

    ap.add_argument("--alpha", type=float, default=0.035,
                    help="Line opacity (default 0.035). Lower => better overlap visibility.")
    ap.add_argument("--lw", type=float, default=0.65)
    ap.add_argument("--blend", default="screen",
                    help="Try blend mode for overlaps: screen|lighten|none (default screen)")

    args = ap.parse_args()

    alpha = max(0.0, min(1.0, args.alpha))
    lw = args.lw
    blend = args.blend.strip().lower()

    # Load data for all three growth models
    data_random = load_data(args.csv_random, args.max_runs, args.progress_every)
    data_preferential = load_data(args.csv_preferential, args.max_runs, args.progress_every)
    data_fitness = load_data(args.csv_fitness, args.max_runs, args.progress_every)

    # ---- Create figure with 3 vertically stacked subplots ----
    fig, (ax1, ax2, ax3) = plt.subplots(3, 1, figsize=(8.5, 12))
    
    # Add overall title
    fig.suptitle("Max ID lengths across ID schemes and growth models", fontsize=14, y=0.995)

    # Plot each growth model
    plot_growth_model(ax1, data_random, alpha, lw, blend, "Random")
    plot_growth_model(ax2, data_preferential, alpha, lw, blend, "Preferential")
    plot_growth_model(ax3, data_fitness, alpha, lw, blend, "Fitness")

    # Create single legend at the top
    proxy = [
        Patch(facecolor=COLORS[s], edgecolor="none",
            label=s if s != "BitFlip" else "Binary")
        for s in STRATS
    ]
    ax1.legend(handles=proxy, loc="upper left", frameon=False, ncol=len(proxy))

    plt.tight_layout()
    plt.savefig(args.out, dpi=args.dpi)
    plt.close(fig)

    print(f"Saved plot to {args.out}")


if __name__ == "__main__":
    main()