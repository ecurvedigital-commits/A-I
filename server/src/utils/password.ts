import { randomBytes } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

/* Argon2id in WebAssembly: works on every server, also on web hosting whose system libraries are old.
   The settings and the saved form are the same as before, so older passwords stay valid. */
export const hashPassword = (password: string) => argon2id({ password, salt: randomBytes(16), memorySize: 65536, iterations: 3, parallelism: 4, hashLength: 32, outputType: 'encoded' });
export const verifyPassword = (hash: string, password: string) => argon2Verify({ hash, password });
