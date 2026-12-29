#!/usr/bin/env node
import { runHooksCli } from "./cli.js";

process.exitCode = await runHooksCli(process.argv.slice(2));
