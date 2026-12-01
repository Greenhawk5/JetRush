import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

test('Production bundle.js has valid JavaScript syntax and compiles cleanly', () => {
    const bundlePath = path.resolve('bundle.js');
    assert.ok(fs.existsSync(bundlePath), 'bundle.js must exist');
    
    const code = fs.readFileSync(bundlePath, 'utf8');
    assert.ok(code.length > 5000, 'bundle.js should contain substantial code');
    
    // Test compilation without execution in Node vm
    assert.doesNotThrow(() => {
        new vm.Script(code, { filename: 'bundle.js' });
    }, 'bundle.js must be syntactically valid JavaScript');
});

test('dist/index.html is a complete standalone valid HTML document', () => {
    const htmlPath = path.resolve('dist/index.html');
    assert.ok(fs.existsSync(htmlPath), 'dist/index.html must exist');
    
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes('<canvas id="gameCanvas"></canvas>'));
    assert.ok(html.includes('JET RUSH') || html.includes('Jet Rush'));
    assert.ok(html.includes('addEventListener'));
});

