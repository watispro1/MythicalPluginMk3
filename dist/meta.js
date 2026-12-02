"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FRAMEWORK_VERSION = exports.FRAMEWORK_NAME = void 0;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
/**
 * The package's name and version, read from package.json so they are written
 * down in exactly one place. This file sits one level below the package root
 * both in src/ and in dist/, so the same relative path works for both.
 */
const pkg = JSON.parse((0, node_fs_1.readFileSync)((0, node_path_1.join)(__dirname, "..", "package.json"), "utf8"));
exports.FRAMEWORK_NAME = pkg.name;
exports.FRAMEWORK_VERSION = pkg.version;
