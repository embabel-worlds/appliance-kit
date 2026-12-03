"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NOT_READY = void 0;
/**
 * The envelope outcome of a run refused because the world is rebuilding to take in a change (a
 * key stored, a realm installed or refreshed), with error code `WORLD_REBUILDING`. It arrives with
 * status FAILED, yet it is neither EMPTY nor SOURCE_UNAVAILABLE: nothing was fetched from any
 * source, and running it again once the rebuild ends answers it. The error's message says roughly
 * when, in the server's words, and is what a surface shows.
 */
exports.NOT_READY = 'NOT_READY';
//# sourceMappingURL=contracts.js.map