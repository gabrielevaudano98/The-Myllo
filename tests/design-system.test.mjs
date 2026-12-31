import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import ts from 'typescript';

/**
 * Source-level guard for only the explicitly migrated surfaces. Visual/a11y
 * acceptance still belongs to the browser matrix and independent reviewer.
 * CSS token definitions live in shared styles, not in these feature files.
 */
const components = ['src/components/ClientForm.tsx', 'src/components/NewQuoteDialog.tsx', 'src/components/PdfViewerModal.tsx'];
const styles = ['src/styles/customer-form.css', 'src/styles/pdf-dialogs.css'];
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const line = (source, offset) => source.slice(0, offset).split('\n').length;
const legacyUtility = /\b(?:bg|text|border|ring|outline|fill|stroke|shadow|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brand|white|black)(?:-\d{2,3})?(?=\b|\/)/g;
const hardcodedColor = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|device-cmyk)\s*\(/gi;
const semanticColorProps = /^(?:color|background(?:-color)?|(?:border|outline)(?:-(?:block|inline|top|right|bottom|left|start|end))*(?:-color)?|(?:caret|accent|text-decoration)-color|fill|stroke)$/i;
const colorKeywords = new Set(['var', 'color-mix', 'in', 'srgb', 'srgb-linear', 'transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'none', 'solid', 'dashed', 'dotted', 'double', 'thin', 'medium', 'thick', 'px', 'rem', 'em']);
const problems = (file, source, css = false) => {
  // Preserve offset/line information while ignoring comments (including CSS docs).
  const code = source.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '));
  const result = [];
  const report = (regex, explanation) => {
    for (const match of code.matchAll(regex)) result.push(`${file}:${line(source, match.index)} ${explanation}: ${match[0]}`);
  };
  if (css) {
    report(hardcodedColor, 'Use semantic tokens for color');
    report(/\b(?:linear|radial|conic)-gradient\s*\(/gi, 'Avoid feature gradients');
    report(/\b(?:box|text)-shadow\s*:\s*(?!\s*(?:none|var\())[\w\d-][^;}]*?(?=[;}])/gi, 'Use shared shadow token or none');
    report(/\btransition\s*:\s*all\b/gi, 'Transition specific properties');
    postcss.parse(code, { from: file }).walkDecls(declaration => {
      if (!semanticColorProps.test(declaration.prop)) return;
      // A token reference may include a fallback, which is checked too.
      const expression = declaration.value.replace(/--[\w-]+/g, '');
      const unknown = (expression.match(/\b[A-Za-z][\w-]*\b/g) || []).filter(word => !colorKeywords.has(word.toLowerCase()));
      if (unknown.length && !hardcodedColor.test(declaration.value) && !/gradient\s*\(/i.test(declaration.value)) {
        result.push(`${file}:${declaration.source.start.line} Use tokens, not named color or custom color expression: ${declaration.value}`);
      }
      hardcodedColor.lastIndex = 0;
    });
  } else {
    report(legacyUtility, 'Replace retired color utility with a semantic CSS class');
    report(/\b(?:bg-gradient-to-|shadow-(?:lg|xl|2xl)|transition-all)\S*/g, 'Avoid legacy gradient/shadow/motion');
    report(/\b(?:bg|text|border|ring|outline|fill|stroke|shadow|from|via|to)-\[[^\]]+\]/g, 'Use semantic CSS instead of arbitrary palette/shadow utilities');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = node => {
      const bad = message => result.push(`${file}:${line(source, node.getStart(ast))} ${message}`);
      if (ts.isJsxAttribute(node) && node.name.getText(ast) === 'style') {
        bad('Use scoped token-based CSS instead of inline styles');
      }
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const path = node.moduleSpecifier.text;
        const canonical = path === './Button' || /(?:^|\/)ui\/(?:Button|Dialog)$/.test(path) || (file.startsWith('components/ui/') && /^\.\/(?:Button|Dialog)$/.test(path));
        if (/(?:^|\/)(?:Button|Input|Dialog|Modal)(?:\.tsx?)?$/.test(path) && !canonical) bad('Use the canonical primitive: ' + path);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  return result;
};

test('migrated client and PDF features only use canonical design tokens', () => {
  const issues = [...components.flatMap(file => problems(file, read(file))),
    ...styles.flatMap(file => problems(file, read(file), true))];
  assert.deepEqual(issues, [], issues.join('\n'));
  for (const file of components) assert.match(read(file), /import \{[^}]*\bButton\b[^}]*\} from ['"](?:\.\.\/)+components\/ui['"]/, `${file}: use canonical Button`);
});

test('design guard catches regressions and accepts semantic styles', () => {
  assert.equal(problems('good.tsx', '<Button className="customer-action" variant="secondary" />').length, 0);
  assert.equal(problems('good.css', '.action {color: var(--ink); background: var(--panel); box-shadow: none; transition: color .15s;} ', true).length, 0);
  const component = problems('bad.tsx', '\n<Button className="dark:bg-slate-800 shadow-xl transition-all" />');
  assert.equal(component.length, 3);
  assert.match(component[0], /bad\.tsx:2/);
  const css = problems('bad.css', '\n.a{color:#fff;background:linear-gradient(red,blue);box-shadow:0 1px 5px var(--ink);transition: all .2s}', true);
  assert.equal(css.length, 4);
  assert.match(css[0], /bad\.css:2/);
});

test('guard rejects named and modern CSS colors, style attributes and arbitrary utilities', () => {
  for (const [file, code, css] of [
    ['bad.css', '.a{ color: rebeccapurple; }', true],
    ['bad.css', '.a{ background: oklch(.5 .2 250); }', true],
    ['bad.css', '.a{ border: 1px solid red; }', true],
    ['bad.tsx', '<div style={{ color: "red" }} />', false],
    ['bad.tsx', '<div className="bg-[#1d2020] shadow-[1px_2px_5px_#000]" />', false],
    ['bad.tsx', 'import { Button } from "./legacy/Button";', false]
  ]) assert.ok(problems(file, code, css).length, code);
  assert.deepEqual(problems('good.css', '.a{ background: color-mix(in srgb, var(--panel) 70%, transparent); border: 1px solid var(--rule); }', true), []);
});

// #36 foundation: primitives, global CSS and token contrast.
const primitives = ['Button', 'IconButton', 'Field', 'SegmentedControl', 'Switch', 'Card', 'Dialog', 'Menu', 'EmptyState', 'InlineStatus']
  .map(name => `components/ui/${name}.tsx`);
const tokenStyles = ['src/styles/ui.css', 'src/styles/workspace.css', 'src/styles/registry.css', 'src/styles/clients.css', 'src/styles/new-quote.css', 'src/styles/settings.css', 'src/styles/quote-editor.css', 'src/pages/Login.css'];

test('ui primitives and shared stylesheets use only semantic tokens', () => {
  const issues = [...[...primitives, 'src/components/ConfirmationModal.tsx'].flatMap(file => problems(file, read(file))),
    ...tokenStyles.flatMap(file => problems(file, read(file), true))];
  assert.deepEqual(issues, [], issues.join('\n'));
});

const tokens = read('src/styles/tokens.css');
const block = selector => tokens.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))[1];
const hexTokens = selector => Object.fromEntries([...block(selector).matchAll(/--(color-[\w-]+):\s*(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]]));
const luminance = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('light and dark themes define the same colour tokens', () => {
  const light = Object.keys(hexTokens(':root')).sort();
  const dark = Object.keys(hexTokens('html.dark')).sort();
  assert.deepEqual(dark, light);
});

test('token pairs meet WCAG 2.2 AA contrast in both themes', () => {
  const text = [['ink', 'canvas'], ['ink', 'surface'], ['ink', 'sunken'], ['ink-muted', 'canvas'], ['ink-muted', 'surface'], ['ink-muted', 'sunken'],
    ['on-primary', 'primary'], ['on-primary', 'primary-hover'], ['accent', 'surface'], ['accent', 'canvas'], ['on-accent', 'accent-fill'], ['on-brand', 'brand-surface'],
    ['danger', 'surface'], ['danger', 'danger-surface'], ['success', 'success-surface'], ['warning', 'warning-surface'], ['info', 'info-surface'], ['ink', 'selected']];
  const nonText = [['line-strong', 'surface'], ['line-strong', 'canvas'], ['focus', 'surface'], ['focus', 'canvas'], ['primary', 'canvas']];
  for (const selector of [':root', 'html.dark']) {
    const t = { ...hexTokens(':root'), ...hexTokens(selector) };
    for (const [fg, bg] of text) assert.ok(ratio(t[`color-${fg}`], t[`color-${bg}`]) >= 4.5, `${selector} ${fg}/${bg} ${ratio(t[`color-${fg}`], t[`color-${bg}`]).toFixed(2)} < 4.5`);
    for (const [fg, bg] of nonText) assert.ok(ratio(t[`color-${fg}`], t[`color-${bg}`]) >= 3, `${selector} ${fg}/${bg} < 3`);
  }
});

test('control borders are soft at rest and strong on hover (#167)', () => {
  const ui = read('src/styles/ui.css');
  const rule = selector => ui.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[2] ?? '';
  assert.match(rule('.ui-input'), /border:\s*1px solid var\(--color-line-control\)/);
  assert.match(rule('.ui-input:hover:not(:disabled):not(:focus):not([readonly])'), /var\(--color-line-strong\)/);
  assert.match(rule('.ui-input:focus'), /var\(--color-primary\)/);
  assert.match(rule('.myllo-button.myllo-button--outline'), /var\(--color-line-control\)/);
  for (const selector of [':root', 'html.dark']) {
    const t = { ...hexTokens(':root'), ...hexTokens(selector) };
    const soft = ratio(t['color-line-control'], t['color-surface']);
    assert.ok(soft > ratio(t['color-line'], t['color-surface']) && soft < ratio(t['color-line-strong'], t['color-surface']),
      `${selector} line-control must sit between line and line-strong`);
  }
});

test('no native dialogs, no Georgia on non-headings, one Dialog primitive (#36, #51)', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const walk = dir => readdirSync(new URL('../' + dir, import.meta.url)).flatMap(name => {
    const rel = `${dir}/${name}`;
    return statSync(new URL('../' + rel, import.meta.url)).isDirectory() ? walk(rel) : [rel];
  });
  const files = walk('src').filter(f => /\.(tsx?|css)$/.test(f));
  for (const f of files.filter(f => /\.tsx?$/.test(f))) {
    assert.doesNotMatch(read(f), /\bwindow\.(?:confirm|alert|prompt)\(|createPortal\(/, `${f}: use the shared Dialog, not native dialogs/portals`);
  }
  // Avatar initials and other non-heading text use Work Sans, never the serif display face.
  for (const f of ['src/styles/registry.css', 'src/styles/workspace.css', 'src/index.css']) {
    for (const l of read(f).split('\n')) {
      if (/(?:--font-display|Georgia)/.test(l) && /avatar|initial|\.entry i\b|home-.*mark/.test(l)) assert.fail(`${f}: serif on non-heading: ${l.trim()}`);
    }
  }
  assert.doesNotMatch(read('src/index.css'), /\.entry i[^}]*Georgia/);
});
