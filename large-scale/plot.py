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

import matplotlib.pyplot as plt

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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True)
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

    data = {s: defaultdict(lambda: ([], [])) for s in STRATS}

    total_bytes = os.path.getsize(args.csv)
    line_count = 0

    print(f"Reading CSV: {args.csv}  ({total_bytes/1e6:.1f} MB)")
    sys.stdout.flush()

    with open(args.csv, "r", newline="") as f:
        r = csv.reader(f)
        header = next(r, None)
        if header != ["run", "strategy", "nodes", "max_id"]:
            raise RuntimeError(f"Unexpected header: {header}")

        for row in r:
            line_count += 1
            if line_count % args.progress_every == 0:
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
            if args.max_runs is not None and run >= args.max_runs:
                continue

            nodes = int(row[2])
            val = float(row[3])
            xs, ys = data[strat][run]
            xs.append(nodes)
            ys.append(val)

    print(f"Finished reading CSV ({line_count:,} lines)")
    sys.stdout.flush()

    # ---- Plot ----
    fig, ax = plt.subplots(figsize=(8.5, 5.2))

    alpha = max(0.0, min(1.0, args.alpha))
    lw = args.lw
    blend = args.blend.strip().lower()

    # Interleave draw order by run, so one strategy isn't consistently drawn last.
    runs = sorted(set().union(*[set(data[s].keys()) for s in STRATS]))

    for run in runs:
        for strat in STRATS:
            xs, ys = data[strat].get(run, (None, None))
            if not xs:
                continue
            line, = ax.plot(xs, ys, color=COLORS[strat], alpha=alpha, linewidth=lw)
            if blend != "none":
                # "screen" tends to show overlaps well; "lighten" can also help.
                try_set_blend_mode(line, blend)

    ax.set_xscale("log")
    ax.set_xlabel("uNumber of Nodes (log scale)")
    ax.set_ylabel("Max ID Length (bits)")
    ax.set_title("Max ID growth")
    ax.grid(True, which="both", alpha=0.3)

    # Fast legend: proxy handles only
    proxy = [plt.Line2D([0], [0], color=COLORS[s], lw=2, label=s) for s in STRATS]
    ax.legend(handles=proxy, loc="best", frameon=True)

    plt.tight_layout()
    plt.savefig(args.out, dpi=args.dpi)
    plt.close(fig)

    print(f"Saved plot to {args.out}")


if __name__ == "__main__":
    main()
