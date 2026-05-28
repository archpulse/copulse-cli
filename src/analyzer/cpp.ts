import type { FileNode } from "../types/analysis";
import { createFileNode, initializeFileAnalysis } from "./utils";

export function analyzeCppFile(
	filePath: string,
	baseDir: string,
	contentOverride?: string,
): FileNode | null {
	const init = initializeFileAnalysis(filePath, baseDir, contentOverride);
	if (!init) return null;

	const { content, relativePath, lines, imports, exports, functions } = init;
	const lineArr = content.split("\n");

	const includeRe = /#include\s+["<]([\w./\\_\-]+)[">]/;
	const classRe = /^(?:class|struct|namespace)\s+([\w]+)/;
	const fnRe = /^(?:[a-zA-Z_]\w*(?:::[a-zA-Z_]\w*)*\s+)?([a-zA-Z_]\w*(?:::[a-zA-Z_]\w*)*)\s*\([^)]*\)/;

	for (let i = 0; i < lineArr.length; i++) {
		const line = lineArr[i];
		const trimmed = line.trim();

		// Skip comments and empty lines
		if (trimmed.startsWith("//") || trimmed.startsWith("/*") || !trimmed) continue;

		const mInclude = trimmed.match(includeRe);
		if (mInclude) {
			const imp = mInclude[1];
			if (imp) imports.push(imp);
			continue;
		}

		// Check for class/struct/namespace
		const mClass = trimmed.match(classRe);
		if (mClass) {
			processCppDefinition(line, mClass[1], i, lineArr, exports, functions, false);
			continue;
		}

		// Check for function definitions
		const mFn = trimmed.match(fnRe);
		if (mFn) {
			// Ensure it's not a declaration ending with semicolon
			if (trimmed.endsWith(";")) continue;
			
			// Also make sure it's not a function pointer declaration or something similar.
			// Look for a `{` in the next few lines before any `;`
			let isDefinition = false;
			let foundSemicolon = false;
			for (let j = i; j < Math.min(lineArr.length, i + 5); j++) {
				if (lineArr[j].includes("{")) {
					isDefinition = true;
					break;
				}
				if (lineArr[j].includes(";")) {
					foundSemicolon = true;
					break;
				}
			}

			if (isDefinition && !foundSemicolon) {
				processCppDefinition(line, mFn[1], i, lineArr, exports, functions, true);
				continue;
			}
		}
	}

	return createFileNode(
		filePath,
		relativePath,
		content,
		lines,
		imports,
		exports,
		functions,
	);
}

function processCppDefinition(
	line: string,
	name: string,
	index: number,
	lineArr: string[],
	exports: string[],
	functions: any[],
	isFunction: boolean,
) {
	const isStatic = line.trim().startsWith("static");
	const isExported = !isStatic;
	if (isExported) {
		exports.push(name);
	}

	if (isFunction) {
		const blockLines = extractCppBlock(lineArr, index);
		const complexity = calcCppComplexity(blockLines);

		functions.push({
			name,
			startLine: index + 1,
			endLine: index + blockLines.length,
			complexity,
			isExported,
		});
	}
}

function extractCppBlock(lines: string[], startIdx: number): string[] {
	const block: string[] = [];
	let braceCount = 0;
	let started = false;

	for (let i = startIdx; i < lines.length; i++) {
		const line = lines[i];
		block.push(line);

		const openBraces = (line.match(/{/g) || []).length;
		const closeBraces = (line.match(/}/g) || []).length;

		braceCount += openBraces - closeBraces;

		if (openBraces > 0) started = true;

		if (started && braceCount <= 0) break;
	}
	return block;
}

function calcCppComplexity(lines: string[]): number {
	let complexity = 1;
	// Keywords and operators that increase cyclomatic complexity in C++
	const keywords = /\b(if|else\s+if|for|while|do|switch|case|catch)\b|&&|\|\|/g;
	for (const line of lines) {
		const stripped = line.split("//")[0].split("/*")[0].trim();
		if (!stripped) continue;
		const matches = stripped.match(keywords);
		if (matches) complexity += matches.length;
	}
	return complexity;
}
