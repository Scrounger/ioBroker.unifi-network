// Registers the ts-node ESM loader for the mocha tests (replaces the deprecated --experimental-loader flag).
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('ts-node/esm', pathToFileURL('./'));
