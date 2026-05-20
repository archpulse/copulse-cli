import { EXPLANATIONS } from "../../explain";

export const AGENT_DEFINITIONS = [
	{
		name: "find_similar_functions",
		description: [
			"Identifies structural code duplication using AST fingerprinting.",
			"Finds functions that look the same even if variable names differ.",
			"Example: Use this to find logic that should be extracted into a shared helper.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file to search from.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "suggest_split_strategy",
		description: [
			"Provides a concrete plan to refactor a God File.",
			"Analyzes internal clusters and dependencies to suggest how to break a large file into smaller ones.",
			"Example: Use this when 'codepulse_identity' flags a file as a 'God File'.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the God File.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "get_evolutionary_risk",
		description: [
			"Detects code 'rot' by correlating age, complexity, and churn.",
			"Finds files that are becoming increasingly dangerous to modify.",
			"Example: Use this to prioritize refactoring in files with both high complexity and high change frequency.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "explain_concept",
		description: "Explains architectural concepts like 'God File' or 'Cyclomatic Complexity'.",
		inputSchema: {
			type: "object",
			properties: {
				topic: {
					type: "string",
					enum: Object.keys(EXPLANATIONS),
					description: "The topic to explain.",
				},
			},
		},
	},
	{
		name: "list_plugins",
		description: "Lists loaded analysis plugins.",
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "get_semantic_slice",
		description: [
			"CRITICAL for context efficiency.",
			"Returns only the specific function, class, or export from a file.",
			"Avoids reading thousands of lines when only one function is relevant.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The path of the file.",
				},
				symbol: {
					type: "string",
					description: "The name of the function, class, or variable to extract.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file", "symbol"],
		},
	},
	{
		name: "predict_change_impact",
		description: [
			"Predicts the blast radius of a change to a specific symbol.",
			"Checks which files depend on this file and might be affected.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The path of the file containing the symbol.",
				},
				symbol: {
					type: "string",
					description: "The name of the symbol being changed.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file", "symbol"],
		},
	},
	{
		name: "store_memory",
		description: [
			"Stores a persistent architectural or contextual memory for this project.",
			"Use this to remember weird hacks, design decisions, or bug root causes across sessions.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				memory: {
					type: "string",
					description: "The fact or decision to remember.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["memory"],
		},
	},
	{
		name: "get_memories",
		description: "Retrieves all stored project memories.",
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
		},
	},
	{
		name: "simulate_edit",
		description: [
			"Performs a 'dry run' of a code change.",
			"Validates the new code against AST rules and checks if it introduces architectural violations.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The path of the file to modify.",
				},
				new_content: {
					type: "string",
					description: "The full proposed content of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file", "new_content"],
		},
	},
	{
		name: "optimize_context_for_claude",
		description: [
			"CRITICAL for large projects.",
			"Identifies the minimal set of files relevant to a specific goal to stay within token limits.",
			"Example: 'optimize_context_for_claude(goal=\"fix authentication bug\")' will return only auth-related files.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				goal: {
					type: "string",
					description: "The task or goal you are trying to achieve.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["goal"],
		},
	},
];
