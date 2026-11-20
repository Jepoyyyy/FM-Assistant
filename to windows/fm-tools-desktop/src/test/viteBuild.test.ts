import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Vite and React Router Scaffolding', () => {
  it('has valid vite.config.ts and index.html entry', () => {
    const root = path.resolve(__dirname, '../..');
    expect(fs.existsSync(path.join(root, 'vite.config.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/main.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'src/App.tsx'))).toBe(true);
  });
});
