import { execSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { runWithAnalysis } from "./run-analysis";
import { SYMBOLS } from "../utils/terminal";

interface VerifyStep {
	name: string;
	command: string;
	description: string;
}

export async function runVerify(dir: string = ".") {
	const absDir = path.resolve(dir);
	console.log(chalk.bold.cyan(`\n🔍 Starting Project Verification in ${absDir}`));
	console.log(chalk.gray("─".repeat(50)));

	const stack = detectStack(absDir);
	const steps = getVerifySteps(absDir, stack);

	if (steps.length === 0) {
		console.log(chalk.yellow("  ! No verification steps identified for this project stack."));
		return;
	}

	let failed = false;
	const failures: { step: string; output: string }[] = [];

	for (const step of steps) {
		const spinner = ora(chalk.white(step.name)).start();
		try {
			execSync(step.command, { cwd: absDir, stdio: "pipe" });
			spinner.succeed(chalk.green(step.name));
		} catch (error: any) {
			spinner.fail(chalk.red(`${step.name} failed`));
			failed = true;
			failures.push({
				step: step.name,
				output: error.stderr?.toString() || error.stdout?.toString() || "No output",
			});
			// Some steps are critical, stop if they fail?
			// For now, let's continue to get a full report.
		}
	}

	// Dynamic Step: Impacted Tests
	const testSpinner = ora(chalk.white("Running impacted tests...")).start();
	try {
		const impactedInfo = await runImpactedTests(absDir);
		if (impactedInfo.total === 0) {
			testSpinner.succeed(chalk.green("No impacted tests to run."));
		} else if (impactedInfo.failed > 0) {
			testSpinner.fail(chalk.red(`Tests failed: ${impactedInfo.failed} / ${impactedInfo.total}`));
			failed = true;
			failures.push({
				step: "Impacted Tests",
				output: impactedInfo.output,
			});
		} else {
			testSpinner.succeed(chalk.green(`Tests passed: ${impactedInfo.total} / ${impactedInfo.total}`));
		}
	} catch (error: any) {
		testSpinner.fail(chalk.red("Impacted tests failed to run."));
		failed = true;
		failures.push({
			step: "Test Execution",
			output: error.message,
		});
	}

	console.log(chalk.gray("─".repeat(50)));

	if (!failed) {
		console.log(chalk.bold.green(`\n Verification successful! Project is in GOD MODE. ${SYMBOLS.check}\n`));
		process.exit(0);
	} else {
		console.log(chalk.bold.red(`\n Verification failed\n`));
		
		for (const failure of failures) {
			console.log(chalk.bold.white(`[${failure.step} Failures]`));
			const lines = failure.output.split("\n").slice(0, 10);
			lines.forEach(l => console.log(chalk.gray(`  ${l}`)));
			if (failure.output.split("\n").length > 10) console.log(chalk.gray("  ..."));
			console.log("");
		}

		// Attempt Root Cause Analysis
		await printRootCause(absDir);
		
		process.exit(1);
	}
}

function isCommandAvailable(cmd: string): boolean {
	try {
		const platform = process.platform;
		execSync(
			platform === "win32"
				? `where ${cmd}`
				: `command -v ${cmd}`,
			{ stdio: "ignore" },
		);
		return true;
	} catch {
		return false;
	}
}

export function detectStack(dir: string) {
	const hasPkgJson = fs.existsSync(path.join(dir, "package.json"));
	const hasTsConfig = fs.existsSync(path.join(dir, "tsconfig.json"));
	const hasPyProject = fs.existsSync(path.join(dir, "pyproject.toml"));
	const hasCargoToml = fs.existsSync(path.join(dir, "Cargo.toml"));
	const hasCMake = fs.existsSync(path.join(dir, "CMakeLists.txt"));
	const hasMakefile = fs.existsSync(path.join(dir, "Makefile"));
	
	if (hasPkgJson && hasTsConfig) return "typescript-node";
	if (hasPkgJson) return "javascript-node";
	if (hasPyProject) return "python";
	if (hasCargoToml) return "rust";
	if (hasCMake || hasMakefile) return "cpp";
	return "unknown";
}

export function getVerifySteps(dir: string, stack: string): VerifyStep[] {
	const steps: VerifyStep[] = [];
	const pkgPath = path.join(dir, "package.json");
	let scripts: any = {};
	if (fs.existsSync(pkgPath)) {
		try {
			scripts = JSON.parse(fs.readFileSync(pkgPath, "utf-8")).scripts || {};
		} catch {}
	}

	if (stack.includes("node")) {
		// 1. Typecheck
		if (scripts.typecheck) {
			steps.push({ name: "Typecheck", command: "npm run typecheck", description: "Run TS type check" });
		} else if (stack === "typescript-node") {
			steps.push({ name: "Typecheck", command: "npx tsc --noEmit", description: "Run tsc --noEmit" });
		}

		// 2. Build
		if (scripts.build) {
			steps.push({ name: "Build", command: "npm run build", description: "Verify build completion" });
		}

		// 3. Lint
		if (scripts.lint) {
			steps.push({ name: "Lint", command: "npm run lint", description: "Check code style" });
		}
	} else if (stack === "python") {
		if (fs.existsSync(path.join(dir, "ruff.toml")) || fs.existsSync(path.join(dir, ".ruff.toml"))) {
			steps.push({ name: "Lint (Ruff)", command: "ruff check .", description: "Python linting" });
		}
	} else if (stack === "rust") {
		steps.push({ name: "Typecheck (cargo check)", command: "cargo check", description: "Verify type/compilation errors quickly" });
		steps.push({ name: "Lint (cargo clippy)", command: "cargo clippy -- -D warnings", description: "Rust linting with clippy" });
		steps.push({ name: "Build (cargo build)", command: "cargo build", description: "Verify build completion" });
	} else if (stack === "cpp") {
		if (fs.existsSync(path.join(dir, "CMakeLists.txt"))) {
			steps.push({ name: "CMake Configure", command: "cmake -B build", description: "Configure CMake build" });
			steps.push({ name: "CMake Build", command: "cmake --build build", description: "Build CMake project" });
		} else if (fs.existsSync(path.join(dir, "Makefile"))) {
			steps.push({ name: "Make Build", command: "make", description: "Compile using Makefile" });
		}
		if (isCommandAvailable("cppcheck")) {
			steps.push({ name: "Lint (Cppcheck)", command: "cppcheck --enable=warning --quiet .", description: "C/C++ linting with cppcheck" });
		}
	}

	return steps;
}

async function runImpactedTests(dir: string): Promise<{ total: number; failed: number; output: string }> {
	// 1. Find changed files in git
	let changedFiles: string[] = [];
	try {
		const diff = execSync("git diff --name-only HEAD", { cwd: dir }).toString();
		const cached = execSync("git diff --name-only --cached", { cwd: dir }).toString();
		changedFiles = Array.from(new Set([...diff.split("\n"), ...cached.split("\n")]))
			.filter(f => f.trim() && fs.existsSync(path.join(dir, f)));
	} catch {
		// Not a git repo or no diff
		return { total: 0, failed: 0, output: "" };
	}

	if (changedFiles.length === 0) return { total: 0, failed: 0, output: "" };

	// 2. Analyze project to get graph
	const result = await runWithAnalysis(dir, { silent: true });
	
	// 3. Find impacted files
	const impacted = new Set<string>();
	changedFiles.forEach(f => {
		const abs = path.resolve(dir, f);
		impacted.add(abs);
		collectDependents(abs, result.edges, impacted);
	});

	// 4. Find test files among impacted
	const stack = detectStack(dir);
	const testFiles = [...impacted].filter(f => 
		f.includes(".test.") || f.includes(".spec.") || f.includes("/tests/") || f.includes("/test/") || 
		(stack === "rust" && f.endsWith(".rs")) ||
		(stack === "cpp" && /\.(cpp|cc|cxx|c|hpp|h|hh|hxx)$/i.test(f))
	).map(f => path.relative(dir, f));

	if (testFiles.length === 0) return { total: 0, failed: 0, output: "" };

	// 5. Run tests (guessing test runner)
	if (stack === "rust") {
		try {
			const cmd = `cargo test`;
			const output = execSync(cmd, { cwd: dir, stdio: "pipe" }).toString();
			return { total: testFiles.length, failed: 0, output };
		} catch (error: any) {
			return { 
				total: testFiles.length, 
				failed: 1, 
				output: error.stderr?.toString() || error.stdout?.toString() || error.message 
			};
		}
	}

	if (stack === "cpp") {
		try {
			const cmd = fs.existsSync(path.join(dir, "CMakeLists.txt"))
				? "ctest --test-dir build"
				: "make test";
			const output = execSync(cmd, { cwd: dir, stdio: "pipe" }).toString();
			return { total: testFiles.length, failed: 0, output };
		} catch (error: any) {
			return { 
				total: testFiles.length, 
				failed: 1, 
				output: error.stderr?.toString() || error.stdout?.toString() || error.message 
			};
		}
	}

	const pkgPath = path.join(dir, "package.json");
	let runner = "npm test --";
	if (fs.existsSync(pkgPath)) {
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
		if (pkg.devDependencies?.vitest || pkg.dependencies?.vitest) runner = "npx vitest run";
		else if (pkg.devDependencies?.jest || pkg.dependencies?.jest) runner = "npx jest --findRelatedTests";
	}

	try {
		const cmd = `${runner} ${testFiles.join(" ")}`;
		const output = execSync(cmd, { cwd: dir, stdio: "pipe" }).toString();
		return { total: testFiles.length, failed: 0, output };
	} catch (error: any) {
		return { 
			total: testFiles.length, 
			failed: 1, // Simplified for now
			output: error.stderr?.toString() || error.stdout?.toString() || error.message 
		};
	}
}

function collectDependents(id: string, edges: any[], visited: Set<string>) {
	edges.forEach(e => {
		if (e.to === id && !visited.has(e.from)) {
			visited.add(e.from);
			collectDependents(e.from, edges, visited);
		}
	});
}

async function printRootCause(dir: string) {
	try {
		const diff = execSync("git diff --name-only HEAD", { cwd: dir }).toString();
		const files = diff.split("\n").filter(f => f.trim());
		if (files.length > 0) {
			console.log(chalk.bold.yellow("Most likely root cause:"));
			console.log(chalk.white(`  Changes in ${chalk.cyan(files[0])} might have broken the contract.`));
			console.log(chalk.gray(`  Impacted area includes ${files.length} files.`));
		}
	} catch {}
}
