import { HighlightThemeName } from '../types';

const HIGHLIGHT_THEMES: Record<HighlightThemeName, string> = {
  theme: `
pre.hljs {
  padding: 1rem 1.25rem;
  border-radius: 4px;
  overflow-x: auto;
  line-height: 1.55;
  font-size: 0.88em;
}
pre.hljs code { background: transparent; color: #24292e; padding: 0; }
.hljs-doctag, .hljs-keyword, .hljs-meta .hljs-keyword, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-variable.language_ { color: #c62828; }
.hljs-title, .hljs-title.class_, .hljs-title.class_.inherited__, .hljs-title.function_ { color: #6a1b9a; }
.hljs-attr, .hljs-attribute, .hljs-literal, .hljs-meta, .hljs-number, .hljs-operator, .hljs-variable, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id { color: #0277bd; }
.hljs-regexp, .hljs-string, .hljs-meta .hljs-string { color: #2e7d32; }
.hljs-built_in, .hljs-symbol { color: #d84315; }
.hljs-comment, .hljs-code, .hljs-formula { color: #607d8b; font-style: italic; }
.hljs-name, .hljs-quote, .hljs-selector-tag, .hljs-selector-pseudo { color: #1b5e20; }
.hljs-addition { color: #1b5e20; background-color: #c8e6c9; }
.hljs-deletion { color: #b71c1c; background-color: #ffcdd2; }
`,
  'github-dark': `
pre.hljs {
  background: #0d1117 !important;
  color: #e6edf3 !important;
  padding: 1rem 1.25rem;
  border-radius: 8px;
  overflow-x: auto;
  line-height: 1.55;
  font-size: 0.9em;
}
pre.hljs code { background: transparent; color: inherit; padding: 0; }
.hljs-doctag, .hljs-keyword, .hljs-meta .hljs-keyword, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-variable.language_ { color: #ff7b72; }
.hljs-title, .hljs-title.class_, .hljs-title.class_.inherited__, .hljs-title.function_ { color: #d2a8ff; }
.hljs-attr, .hljs-attribute, .hljs-literal, .hljs-meta, .hljs-number, .hljs-operator, .hljs-variable, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id { color: #79c0ff; }
.hljs-regexp, .hljs-string, .hljs-meta .hljs-string { color: #a5d6ff; }
.hljs-built_in, .hljs-symbol { color: #ffa657; }
.hljs-comment, .hljs-code, .hljs-formula { color: #8b949e; font-style: italic; }
.hljs-name, .hljs-quote, .hljs-selector-tag, .hljs-selector-pseudo { color: #7ee787; }
.hljs-subst { color: #e6edf3; }
.hljs-section { color: #1f6feb; font-weight: bold; }
.hljs-addition { color: #aff5b4; background-color: #033a16; }
.hljs-deletion { color: #ffdcd7; background-color: #67060c; }
`,
  github: `
pre.hljs {
  background: #f6f8fa !important;
  color: #24292e !important;
  padding: 1rem 1.25rem;
  border-radius: 8px;
  border: 1px solid #d0d7de;
  overflow-x: auto;
  line-height: 1.55;
  font-size: 0.9em;
}
pre.hljs code { background: transparent; color: inherit; padding: 0; }
.hljs-doctag, .hljs-keyword, .hljs-meta .hljs-keyword, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-variable.language_ { color: #d73a49; }
.hljs-title, .hljs-title.class_, .hljs-title.class_.inherited__, .hljs-title.function_ { color: #6f42c1; }
.hljs-attr, .hljs-attribute, .hljs-literal, .hljs-meta, .hljs-number, .hljs-operator, .hljs-variable, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id { color: #005cc5; }
.hljs-regexp, .hljs-string, .hljs-meta .hljs-string { color: #032f62; }
.hljs-built_in, .hljs-symbol { color: #e36209; }
.hljs-comment, .hljs-code, .hljs-formula { color: #6a737d; font-style: italic; }
.hljs-name, .hljs-quote, .hljs-selector-tag, .hljs-selector-pseudo { color: #22863a; }
.hljs-addition { color: #22863a; background-color: #f0fff4; }
.hljs-deletion { color: #b31d28; background-color: #ffeef0; }
`,
  'atom-one-dark': `
pre.hljs {
  background: #282c34 !important;
  color: #abb2bf !important;
  padding: 1rem 1.25rem;
  border-radius: 8px;
  overflow-x: auto;
  line-height: 1.55;
  font-size: 0.9em;
}
pre.hljs code { background: transparent; color: inherit; padding: 0; }
.hljs-comment, .hljs-quote { color: #5c6370; font-style: italic; }
.hljs-doctag, .hljs-keyword, .hljs-formula { color: #c678dd; }
.hljs-section, .hljs-name, .hljs-selector-tag, .hljs-deletion, .hljs-subst { color: #e06c75; }
.hljs-literal { color: #56b6c2; }
.hljs-string, .hljs-regexp, .hljs-addition, .hljs-attribute, .hljs-meta .hljs-string { color: #98c379; }
.hljs-attr, .hljs-variable, .hljs-template-variable, .hljs-type, .hljs-selector-class, .hljs-selector-attr, .hljs-selector-pseudo, .hljs-number { color: #d19a66; }
.hljs-symbol, .hljs-bullet, .hljs-link, .hljs-meta, .hljs-selector-id, .hljs-title { color: #61aeee; }
.hljs-built_in, .hljs-title.class_, .hljs-class .hljs-title { color: #e6c07b; }
`,
  vs: `
pre.hljs {
  background: #ffffff !important;
  color: #1e1e1e !important;
  padding: 1rem 1.25rem;
  border-radius: 6px;
  border: 1px solid #d4d4d4;
  overflow-x: auto;
  line-height: 1.55;
  font-size: 0.9em;
}
pre.hljs code { background: transparent; color: inherit; padding: 0; }
.hljs-comment, .hljs-quote, .hljs-variable { color: #008000; }
.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-name, .hljs-tag { color: #0000ff; }
.hljs-string, .hljs-title, .hljs-section, .hljs-attribute, .hljs-literal, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-addition { color: #a31515; }
.hljs-deletion, .hljs-selector-attr, .hljs-selector-pseudo, .hljs-meta { color: #2b91af; }
.hljs-doctag { color: #808080; }
.hljs-attr { color: #ff0000; }
.hljs-symbol, .hljs-bullet, .hljs-link { color: #00b0e8; }
`,
};

export function getHighlightThemeCss(theme: HighlightThemeName): string {
  return HIGHLIGHT_THEMES[theme] ?? HIGHLIGHT_THEMES.theme;
}
