import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
from scipy.optimize import curve_fit
import argparse
import sys

# Model: No intercept, forced through (1, 0)
def log_model(x, a):
    return a * np.log(x)

def calculate_derivative(x, y):
    ln_x = np.log(x)
    return np.gradient(y, ln_x)

def analyze_and_extract(csv_path, growth_name):
    print(f"\n{'='*20} {growth_name} {'='*20}")
    
    try:
        df = pd.read_csv(csv_path)
    except Exception as e:
        print(f"Error reading {csv_path}: {e}")
        return

    # Aggregate 1,000 runs into Mean and StdDev
    stats = df.groupby(['strategy', 'nodes'])['max_id'].agg(['mean', 'std']).reset_index()
    
    strats = ["Dewey", "BitFlip", "Token"]
    colors = {"Dewey": "tab:blue", "BitFlip": "tab:red", "Token": "tab:green"}
    
    fig, (ax_mu, ax_std, ax_der) = plt.subplots(3, 1, figsize=(10, 15), sharex=True)
    fig.suptitle(f"Weighted Statistical Fit: {growth_name} Model", fontsize=16)

    for strat in strats:
        data = stats[stats['strategy'] == strat].sort_values('nodes')
        if data.empty: continue
        
        # We start from x > 1 because ln(1) = 0, which is the fixed intercept
        data = data[data['nodes'] > 1]
        x = data['nodes'].values
        y_mu = data['mean'].values
        y_std = data['std'].values
        
        # Weights: 1/sigma in curve_fit. By using 1/x, weight (1/sigma^2) becomes x^2.
        # This heavily prioritizes the accuracy of the fit at large node counts.
        fit_weights = 1.0 / x 
        
        # 1. Fit Mean (mu)
        popt_mu, _ = curve_fit(log_model, x, y_mu, sigma=fit_weights)
        a_mu = popt_mu[0]
        
        # 2. Fit Standard Deviation (sigma)
        popt_sigma, _ = curve_fit(log_model, x, y_std, sigma=fit_weights)
        a_sigma = popt_sigma[0]
        
        # Output Equation
        # Representing as: y = (a_mu * ln(x)) +/- (a_sigma * ln(x))
        # Factorized: y = (a_mu +/- a_sigma) * ln(x)
        print(f"{strat:8}: MaxID ≈ ({a_mu:.4f} ± {a_sigma:.4f}) * ln(n)")

        # --- Plotting ---
        # Mean plot with shaded 1-sigma distribution
        mu_fit = log_model(x, a_mu)
        sigma_fit = log_model(x, a_sigma)
        
        ax_mu.plot(x, y_mu, color=colors[strat], alpha=0.3)
        ax_mu.plot(x, mu_fit, color=colors[strat], linestyle='--', label=f"{strat} Fit")
        ax_mu.fill_between(x, mu_fit - sigma_fit, mu_fit + sigma_fit, 
                           color=colors[strat], alpha=0.1)
        
        # Std Dev plot
        ax_std.plot(x, y_std, 'o', color=colors[strat], alpha=0.4, markersize=3)
        ax_std.plot(x, sigma_fit, color=colors[strat], linestyle=':', 
                   label=f"{strat} $\sigma$ fit ({a_sigma:.4f})")
        
        # Derivative plot for linearity check
        der_y = calculate_derivative(x, y_mu)
        ax_der.plot(x, der_y, color=colors[strat], alpha=0.6)
        ax_der.axhline(a_mu, color=colors[strat], linestyle='--', alpha=0.4)

    # Styling
    ax_mu.set_xscale('log')
    ax_mu.set_ylabel("Mean Max ID (bits)")
    ax_mu.set_title("1. Weighted Mean Fit with $\pm 1\sigma$ Band")
    ax_mu.legend(fontsize='small', ncol=3)
    
    ax_std.set_xscale('log')
    ax_std.set_ylabel("Standard Deviation")
    ax_std.set_title("2. Standard Deviation Fit ")
    ax_std.legend(fontsize='small', ncol=3)

    ax_der.set_xscale('log')
    ax_der.set_ylabel("dy / d(ln x)")
    ax_der.set_xlabel("Number of Nodes ($n$)")
    ax_der.set_title("3. Local Slope (Linearity Check)")

    for ax in [ax_mu, ax_std, ax_der]:
        ax.grid(True, which="both", alpha=0.2)
        ax.spines[['top', 'right']].set_visible(False)

    plt.tight_layout(rect=[0, 0.03, 1, 0.95])
    plt.savefig(f"final_fit_{growth_name.lower()}.png", dpi=200)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--random", required=True)
    parser.add_argument("--preferential", required=True)
    parser.add_argument("--fitness", required=True)
    args = parser.parse_args()

    analyze_and_extract(args.random, "Random")
    analyze_and_extract(args.preferential, "Preferential")
    analyze_and_extract(args.fitness, "Fitness")