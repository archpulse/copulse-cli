import { describe, expect, it } from "vitest";
import { analyzeCppFile } from "./cpp";
import { buildGraph } from "./graph";
import { detectStack, getVerifySteps } from "../commands/verify";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

describe("C++ Analyzer", () => {
	it("should extract imports and functions from C++ code", () => {
		const content = `
#include <iostream>
#include "utils/helper.h"
#include "db.h"

class Database {
public:
    void connect() {
        if (true) {
            std::cout << "Connected" << std::endl;
        }
    }
};

void global_fn(int x) {
    for (int i = 0; i < x; i++) {
        std::cout << i << std::endl;
    }
}
`;
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codepulse-cpp-test-"));
		const filePath = path.join(tmpDir, "main.cpp");
		fs.writeFileSync(filePath, content);

		try {
			const result = analyzeCppFile(filePath, tmpDir);
			expect(result).not.toBeNull();
			if (result) {
				expect(result.imports).toContain("utils/helper.h");
				expect(result.imports).toContain("db.h");
				expect(result.exports).toContain("connect");
				expect(result.exports).toContain("global_fn");

				const connectFn = result.functions.find(f => f.name === "connect");
				expect(connectFn).toBeDefined();
				expect(connectFn?.complexity).toBe(2); // 1 + 1 for 'if'

				const globalFn = result.functions.find(f => f.name === "global_fn");
				expect(globalFn).toBeDefined();
				expect(globalFn?.complexity).toBe(2); // 1 + 1 for 'for'
			}
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it("should calculate complexity for nested C++ structures", () => {
		const content = `
int complex_fn(int x) {
    if (x > 10) {
        for (int i = 0; i < x; i++) {
            if (i % 2 == 0) {
                x--;
            }
        }
    } else if (x > 5 && x < 8) {
        while (x > 0) {
            x--;
        }
    }
    return x;
}
`;
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codepulse-cpp-complexity-"));
		const filePath = path.join(tmpDir, "lib.cpp");
		fs.writeFileSync(filePath, content);

		try {
			const result = analyzeCppFile(filePath, tmpDir);
			if (result) {
				const fnNode = result.functions[0];
				// complexity: 1 (base) + 2 (if / nested if) + 1 (for) + 2 (else if with &&) + 1 (while) = 7
				expect(fnNode.complexity).toBe(7);
			}
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it("should resolve C++ imports and build correct dependency graph", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codepulse-cpp-graph-"));
		const mainPath = path.join(tmpDir, "main.cpp");
		const utilsPath = path.join(tmpDir, "utils.h");
		const dbPath = path.join(tmpDir, "db.h");

		fs.writeFileSync(mainPath, `
#include "utils.h"
#include "db.h"
int main() {}
`);
		fs.writeFileSync(utilsPath, `
#include "db.h"
void helper() {}
`);
		fs.writeFileSync(dbPath, `
void connect() {}
`);

		try {
			const mainNode = analyzeCppFile(mainPath, tmpDir);
			const utilsNode = analyzeCppFile(utilsPath, tmpDir);
			const dbNode = analyzeCppFile(dbPath, tmpDir);

			expect(mainNode).not.toBeNull();
			expect(utilsNode).not.toBeNull();
			expect(dbNode).not.toBeNull();

			if (mainNode && utilsNode && dbNode) {
				const files = [mainNode, utilsNode, dbNode];
				const graphResult = buildGraph(files, tmpDir);

				// Verify dependency edges
				const edges = graphResult.edges;
				
				// main.cpp imports utils.h and db.h
				const mainToUtils = edges.find(e => e.from === mainPath && e.to === utilsPath);
				const mainToDb = edges.find(e => e.from === mainPath && e.to === dbPath);
				
				// utils.h imports db.h
				const utilsToDb = edges.find(e => e.from === utilsPath && e.to === dbPath);

				expect(mainToUtils).toBeDefined();
				expect(mainToDb).toBeDefined();
				expect(utilsToDb).toBeDefined();
			}
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it("should detect C++ stack and return appropriate verification steps", () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "codepulse-cpp-verify-"));
		fs.writeFileSync(path.join(tmpDir, "CMakeLists.txt"), "cmake_minimum_required(VERSION 3.10)");

		try {
			const stack = detectStack(tmpDir);
			expect(stack).toBe("cpp");

			const steps = getVerifySteps(tmpDir, stack);
			expect(steps.some(s => s.name.includes("CMake Configure"))).toBe(true);
			expect(steps.some(s => s.name.includes("CMake Build"))).toBe(true);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});
