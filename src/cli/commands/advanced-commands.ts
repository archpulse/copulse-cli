import * as path from "node:path";
import chalk from "chalk";
import { Command } from "commander";
import {
	runCoupling,
	runExplain,
	runPrRisk,
	runTimeMachineCommand,
	runProfileCommand,
} from "../../commands";
import { t } from "../../utils/i18n";
import { listPlugins } from "../../utils/plugins";

/**
 * Register advanced analysis commands.
 */
export function registerAdvancedCommands(program: Command) {
	program
		.command("coupling [dir]")
		.description(t("cli.cmd.coupling"))
		.action(runCoupling);

	program
		.command("pr-risk")
		.description(t("cli.cmd.pr_risk"))
		.option("--files <list>", "Comma-separated list of changed files")
		.option("--stdin", "Read list of files from stdin")
		.option(
			"--threshold <number>",
			"Risk score threshold to exit with code 1 (default: 60)",
		)
		.action(runPrRisk);

	program
		.command("explain [topic]")
		.description(t("cli.cmd.explain"))
		.action(runExplain);

	program
		.command("time-machine [dir]")
		.description(t("cli.cmd.time_machine"))
		.option(
			"--commits <number>",
			"Number of commit points to sample (default: 30)",
		)
		.option(
			"--strategy <type>",
			"Sampling strategy: max-points, every-nth, interval, tag-only",
		)
		.option(
			"--interval <period>",
			"For interval strategy: daily, weekly, monthly",
		)
		.option("--since <date>", "Only analyze commits after this date")
		.option("--json", "Output as JSON")
		.action(runTimeMachineCommand);

	program
		.command("profile <file>")
		.description(t("cli.cmd.profile"))
		.option("-d, --dir <dir>", "Project directory (default: current)")
		.option(
			"--lang <language>",
			"Force language: js, ts, py (auto-detected by default)",
		)
		.option("--top <number>", "Number of top hotspots to show (default: 20)")
		.option("--json", "Output as JSON")
		.action(runProfileCommand);
}

/**
 * Register plugin management commands.
 */
export function registerPluginCommands(program: Command) {
	const plugins = program
		.command("plugins")
		.description(t("cli.cmd.plugins"));

	plugins
		.command("list")
		.description(t("cli.cmd.plugins_list"))
		.option("--json", "Output as JSON")
		.action(async (opts) => {
			try {
				const loadedPlugins = await listPlugins();

				if (opts.json) {
					console.log(JSON.stringify(loadedPlugins, null, 2));
				} else {
					printPluginList(loadedPlugins);
				}
			} catch (err) {
				console.error(chalk.red("Failed to list plugins:"), err);
				process.exit(1);
			}
		});
}

function printPluginList(plugins: any[]): void {
	if (plugins.length === 0) {
		console.log(chalk.yellow("\n  No plugins found.\n"));
		return;
	}

	console.log(chalk.bold(`\n  💻 Loaded Plugins\n  ${"─".repeat(50)}`));

	for (const plugin of plugins) {
		const statusIcon = plugin.enabled
			? chalk.green("●")
			: chalk.gray("○");
		console.log(
			`\n  ${statusIcon} ${chalk.cyan(plugin.name)} ${chalk.gray(`v${plugin.version}`)}`,
		);
		console.log(`    ${chalk.white(plugin.description)}`);
		console.log(
			`    ${chalk.gray(`Category: ${plugin.category} | Author: ${plugin.author} | File: ${plugin.file}`)}`,
		);
	}
	console.log("");
}
