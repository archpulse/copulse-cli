import * as path from "node:path";
import chalk from "chalk";
import { Command } from "commander";
import {
	runAgentCommand,
	runInstallDeps,
	runLicense,
	runMcpServer,
	runScan,
} from "../commands";
import { setupMcpConfigs } from "../mcp-setup";
import { t } from "../utils/i18n";
import { SYMBOLS } from "../utils/terminal";
import { registerAnalysisCommands, registerReportCommands } from "./commands/analysis-commands";
import { registerAdvancedCommands, registerPluginCommands } from "./commands/advanced-commands";

export function createProgram(pkg: any): Command {
	const program = new Command();

	setupProgramMetadata(program, pkg);
	setupProgramHelp(program);
	registerAgentCommands(program);
	registerUtilityCommands(program);
	registerMcpCommands(program);
	registerScanCommand(program);
	registerAnalysisCommands(program);
	registerReportCommands(program);
	registerAdvancedCommands(program);
	registerPluginCommands(program);

	return program;
}

function setupProgramMetadata(program: Command, pkg: any) {
	program
		.name("codepulse")
		.description(t("cli.description"))
		.version(pkg.version, "-V, --version", t("cli.help.version"))
		.helpOption("-h, --help", t("cli.help.help"));

	program.configureHelp({
		subcommandTerm: (cmd) => chalk.cyan(cmd.name()),
		subcommandDescription: (cmd) => chalk.gray(cmd.description()),
		optionTerm: (option) => chalk.yellow(option.flags),
		optionDescription: (option) => chalk.gray(option.description),
		commandUsage: (command) =>
			chalk.magenta(`${command.name()} ${command.usage()}`),
		commandDescription: (command) => chalk.italic(command.description()),
	});

	// @ts-ignore
	program.helpInformation = function () {
		const info = Command.prototype.helpInformation.call(this);
		return info
			.replace("Usage:", chalk.bold(t("cli.help.usage")))
			.replace("Options:", chalk.bold(t("cli.help.options")))
			.replace("Commands:", chalk.bold(t("cli.help.commands")));
	};
}

function setupProgramHelp(program: Command) {
	program.addHelpText(
		"before",
		`
${chalk.bold.blue("   ______          __     ____         __          ")}
${chalk.bold.blue("  / ____/____  ___/ /__  / __ \\__  __/ /_______  ")}
${chalk.bold.blue(" / /   / __ \\/ _  / _ \\/ /_/ / / / / / ___/ _ \\ ")}
${chalk.bold.blue("/ /___/ /_/ / /_/ /  __/ ____/ /_/ / (__  )  __/ ")}
${chalk.bold.blue("\\____/\\____/\\__,_/\\___/_/    \\__,_/_/____/\\___/  ")}
${chalk.gray("                   Deep Architectural Intelligence")}
`,
	);

	program.addHelpText(
		"after",
		`
${chalk.bold(t("cli.examples"))}
  ${chalk.gray("$")} codepulse scan .
  ${chalk.gray("$")} codepulse watch
  ${chalk.gray("$")} codepulse agents config
  ${chalk.gray("$")} codepulse agent gemini -D

${chalk.gray("Documentation: https://github.com/archpulse/codepulse")}
`,
	);
}

function registerAgentCommands(program: Command) {
	program
		.command("agent [name] [prompt]")
		.description(t("cli.cmd.agent"))
		.action(runAgentCommand);

	program
		.command("agents [command] [subcommand]")
		.description(t("cli.cmd.agents"))
		.action(runAgentCommand);
}

function registerUtilityCommands(program: Command) {
	program
		.command("license <type> [name]")
		.description(t("cli.cmd.license"))
		.action(runLicense);

	program
		.command("install-deps")
		.description(t("cli.cmd.install_deps"))
		.action(runInstallDeps);
}

function registerMcpCommands(program: Command) {
	program
		.command("mcp")
		.description(t("cli.cmd.mcp"))
		.action(async () => {
			try {
				await runMcpServer();
			} catch (err) {
				console.error(chalk.red("MCP Server failed to start:"), err);
				process.exit(1);
			}
		});

	program
		.command("setup-mcp")
		.description(t("cli.cmd.setup_mcp"))
		.option(
			"--rules-only",
			"Only generate agent rules files (.clinerules, .cursorrules, etc.) without MCP config",
		)
		.option(
			"--dir <dir>",
			"Target directory for rules files (default: current directory)",
		)
		.action((opts) => {
			let mcpCount = 0;
			if (!opts.rulesOnly) {
				mcpCount = setupMcpConfigs();
				printMcpStatus(mcpCount);
			}

			const { generateAllAgentRules } = require("../rules/agents/registry");
			const targetDir = opts.dir ? path.resolve(opts.dir) : process.cwd();
			const allRules = generateAllAgentRules(targetDir, { forceCreate: !!opts.rulesOnly });

			printAgentRulesStatus(allRules, mcpCount);
			console.log("");
		});
}

function printMcpStatus(mcpCount: number): void {
	if (mcpCount > 0) {
		console.log(
			chalk.green(
				`\n  ${SYMBOLS.check} Configured CodePulse as MCP server for ${mcpCount} AI agent(s) (including Google Antigravity)`,
			),
		);
	} else {
		console.log(
			chalk.yellow(
				"\n  ! No supported AI agent configurations found on this system.",
			),
		);
	}
}

function printAgentRulesStatus(allRules: Array<{ path: string; name: string }>, mcpCount: number): void {
	if (allRules.length > 0) {
		console.log(chalk.green(`\n  ${SYMBOLS.check} Generated agent rules files:`));
		for (const rule of allRules) {
			console.log(
				chalk.gray(`    ${SYMBOLS.bullet} ${rule.name}: ${rule.path}`),
			);
		}
	} else {
		console.log(
			chalk.gray(
				"\n  All agent rules files already contain CodePulse instructions.",
			),
		);
	}

	const total = mcpCount + allRules.length;
	if (total > 0) {
		console.log(
			chalk.cyan(
				`\n  AI agents (${allRules.length} supported) can now use CodePulse tools for code analysis when it helps.\n`,
			),
		);
	}
}

function registerScanCommand(program: Command) {
	program
		.command("scan [dir]")
		.description(t("cli.cmd.scan"))
		.option("--open", "Open report in browser after generation")
		.option("--sarif", "Generate SARIF report for CI/CD")
		.option("-d, --debug", "Show program issues only")
		.option("--ld", "Show linter debug details (-ld)")
		.option(
			"--ignore-warnings",
			"Hide warning-level issues in detailed output (-diw / -ldiw)",
		)
		.option("--json", "Output issues as JSON (CI-friendly)")
		.option(
			"--focus <type>",
			"Filter by issue type (dead-export|high-complexity|god-file|critical-node)",
		)
		.option("--severity <level>", "Filter by severity (info|warning|error)")
		.option("--max-issues <number>", "Limit number of issues shown")
		.option(
			"--fail-on <level>",
			"Exit with code 1 if issues of this severity exist",
		)
		.option("--precision", "Enable extended analysis mode (uses ESLint for JS/TS)")
		.option("--eslint", "Alias for --precision")
		.option("--engine <type>", "Select linter engine (oxlint|eslint|auto)", "auto")
		.option("--group-by <field>", "Group output by field (file|type|severity)")
		.option("--strict", "Strict mode: treat warnings as errors, lower thresholds")
		.action(runScan);
}
