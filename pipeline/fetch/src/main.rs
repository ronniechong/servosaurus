use clap::Parser;
use servo_fetch::{Cli, SystemClock, run};

fn main() {
    let cli = Cli::parse();
    let env = |key: &str| std::env::var(key).ok();
    let code = run(&cli.command, &env, &SystemClock, &mut std::io::stderr());
    std::process::exit(code);
}
