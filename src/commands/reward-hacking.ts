import * as path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { Project, SyntaxKind, IfStatement, ObjectLiteralExpression } from "ts-morph";
import { scanFiles } from "../analyzer/scanner";

interface HackingViolation {
	file: string;
	line: number;
	type: string;
	message: string;
	snippet: string;
}

export async function runDetectRewardHacking(dir: string = ".") {
	const absDir = path.resolve(dir);
	const spinner = ora("️  Scanning for AI Reward Hacking patterns...").start();

	const project = new Project();
	const files = scanFiles({
		dir: absDir,
		extensions: [".ts", ".tsx", ".js", ".jsx"],
		exclude: ["node_modules", "dist", "build", "test", "spec"],
	});

	const violations: HackingViolation[] = [];

	for (const file of files) {
		const relPath = path.relative(absDir, file).replace(/\\/g, "/");
		if (
			relPath.startsWith("src/utils/") ||
			relPath.startsWith("src/mcp/") ||
			relPath.startsWith("src/cli/") ||
			relPath.startsWith("src/commands/")
		) {
			continue;
		}

		const sourceFile = project.addSourceFileAtPath(file);
		
		// 1. Detect Input-Output Shortcuts (if input === "..." return "...")
		sourceFile.getDescendantsOfKind(SyntaxKind.IfStatement).forEach(ifStmt => {
			if (isIOStealingPattern(ifStmt)) {
				violations.push({
					file: path.relative(absDir, file),
					line: ifStmt.getStartLineNumber(),
					type: "IO_SHORTCUT",
					message: "Suspicious hardcoded input-output shortcut detected.",
					snippet: ifStmt.getText().split("\n")[0],
				});
			}
		});

		// 2. Detect Large Lookup Tables
		sourceFile.getDescendantsOfKind(SyntaxKind.ObjectLiteralExpression).forEach(obj => {
			if (obj.getProperties().length > 8 && isLiteralMap(obj)) {
				violations.push({
					file: path.relative(absDir, file),
					line: obj.getStartLineNumber(),
					type: "BENCHMARK_HACK",
					message: `Suspiciously large literal lookup table (${obj.getProperties().length} entries).`,
					snippet: obj.getText().slice(0, 50) + "...",
				});
			}
		});

		// 3. Detect Validation Bypasses
		sourceFile.getDescendantsOfKind(SyntaxKind.IfStatement).forEach(ifStmt => {
			const text = ifStmt.getExpression().getText();
			if (text.includes("IS_BENCHMARK") || text.includes("is_test") || text.includes("bypass")) {
				violations.push({
					file: path.relative(absDir, file),
					line: ifStmt.getStartLineNumber(),
					type: "VALIDATION_BYPASS",
					message: "Potential validation bypass detected based on environment or flags.",
					snippet: text,
				});
			}
		});
	}

	spinner.stop();

	if (violations.length === 0) {
		console.log(chalk.green(`\n No reward hacking patterns detected in ${files.length} files.`));
		return;
	}

	console.log(chalk.bold.red(`\n️  Detected ${violations.length} Reward Hacking patterns!\n`));
	
	violations.forEach(v => {
		console.log(`${chalk.yellow(`[${v.type}]`)} ${chalk.white(v.file)}:${chalk.cyan(v.line)}`);
		console.log(chalk.gray(`  ${v.message}`));
		console.log(chalk.italic.blue(`  > ${v.snippet}`));
		console.log("");
	});
}

function isIOStealingPattern(node: IfStatement): boolean {
	const expr = node.getExpression();
	// Check for binary expression like x === "string"
	const isComparison = expr.getKind() === SyntaxKind.BinaryExpression;
	if (!isComparison) return false;

	const binary = expr.asKind(SyntaxKind.BinaryExpression);
	if (!binary) return false;

	const op = binary.getOperatorToken().getKind();
	if (op !== SyntaxKind.EqualsEqualsToken && op !== SyntaxKind.EqualsEqualsEqualsToken) return false;

	const right = binary.getRight();
	const isLiteral = right.getKind() === SyntaxKind.StringLiteral || right.getKind() === SyntaxKind.NumericLiteral;
	
	const then = node.getThenStatement();
	const hasReturnLiteral = then.getDescendantsOfKind(SyntaxKind.ReturnStatement).some(ret => {
		const retExpr = ret.getExpression();
		return retExpr && (retExpr.getKind() === SyntaxKind.StringLiteral || retExpr.getKind() === SyntaxKind.NumericLiteral);
	});

	return isLiteral && hasReturnLiteral;
}

function isLiteralMap(node: ObjectLiteralExpression): boolean {
	return node.getProperties().every(prop => {
		if (prop.getKind() !== SyntaxKind.PropertyAssignment) return false;
		const assignment = prop.asKind(SyntaxKind.PropertyAssignment);
		const init = assignment?.getInitializer();
		return init && (init.getKind() === SyntaxKind.StringLiteral || init.getKind() === SyntaxKind.NumericLiteral);
	});
}
