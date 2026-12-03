'use strict';

// Test-only replacement for @iobroker/adapter-core.
// The real package calls process.exit(10) at import time when no js-controller is installed.
// Only the members used by src/main.ts at load time are provided here.

class Adapter {
    constructor(options) {
        this.options = options;
        this.handlers = {};
    }

    /** Stores the handler per event so tests can call it. */
    on(event, handler) {
        this.handlers[event] = handler;
        return this;
    }
}

// Shorthand exports: Node's ESM import of a CJS module only detects named exports written this way.
const I18n = {
    init: async () => undefined,
};

const getAbsoluteDefaultDataDir = () => '';

module.exports = { Adapter, I18n, getAbsoluteDefaultDataDir };
