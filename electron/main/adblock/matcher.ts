export type RuleKind = 'domain' | 'prefix' | 'pattern';

export interface CompiledRule {
  raw: string;
  allow: boolean;
  kind: RuleKind;
  host?: string;
  path?: string;
  prefix?: string;
  regex?: RegExp;
}

export interface AdblockMatcher {
  shouldBlock(url: string): boolean;
  blockRuleCount: number;
  allowRuleCount: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardToRegex(pattern: string): RegExp {
  const parts = pattern.split('*').map(escapeRegex);
  return new RegExp(`^${parts.join('.*')}$`);
}

export function compileRule(line: string): CompiledRule | null {
  let raw = line.trim();
  if (!raw || raw.startsWith('#') || raw.startsWith('!')) return null;

  let allow = false;
  if (raw.startsWith('@@')) {
    allow = true;
    raw = raw.slice(2).trim();
  }
  if (!raw) return null;

  if (raw.startsWith('||')) {
    let body = raw.slice(2);
    if (body.endsWith('^')) body = body.slice(0, -1);
    const slashIndex = body.indexOf('/');
    const hostPart = (slashIndex === -1 ? body : body.slice(0, slashIndex)).toLowerCase();
    if (!hostPart || /[*?^]/.test(hostPart)) return null;
    const pathPart = slashIndex === -1 ? undefined : body.slice(slashIndex);
    const rule: CompiledRule = {
      raw: line.trim(),
      allow,
      kind: 'domain',
      host: hostPart,
    };
    if (pathPart) rule.path = pathPart;
    return rule;
  }

  if (raw.startsWith('|')) {
    const prefix = raw.slice(1);
    if (!prefix) return null;
    if (prefix.includes('*')) {
      return { raw: line.trim(), allow, kind: 'pattern', regex: wildcardToRegex(prefix) };
    }
    return { raw: line.trim(), allow, kind: 'prefix', prefix };
  }

  if (raw.includes('*')) {
    return { raw: line.trim(), allow, kind: 'pattern', regex: wildcardToRegex(raw) };
  }

  return { raw: line.trim(), allow, kind: 'pattern', regex: new RegExp(escapeRegex(raw)) };
}

function hostMatches(hostname: string, ruleHost: string): boolean {
  const host = hostname.toLowerCase();
  return host === ruleHost || host.endsWith(`.${ruleHost}`);
}

export function ruleMatches(rule: CompiledRule, url: URL): boolean {
  if (rule.kind === 'domain') {
    if (!rule.host || !hostMatches(url.hostname, rule.host)) return false;
    if (rule.path) {
      const fullPath = `${url.pathname}${url.search}`.toLowerCase();
      return fullPath.includes(rule.path.toLowerCase());
    }
    return true;
  }
  if (rule.kind === 'prefix') {
    return rule.prefix !== undefined && url.href.startsWith(rule.prefix);
  }
  return rule.regex !== undefined && rule.regex.test(url.href);
}

export function compileRules(lines: string[]): CompiledRule[] {
  const rules: CompiledRule[] = [];
  for (const line of lines) {
    const rule = compileRule(line);
    if (rule) rules.push(rule);
  }
  return rules;
}

export function createMatcher(blockLines: string[], allowLines: string[] = []): AdblockMatcher {
  const allowRules = compileRules(allowLines);
  const blockRules = compileRules(blockLines);

  const shouldBlock = (url: string): boolean => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    for (const rule of allowRules) {
      if (ruleMatches(rule, parsed)) return false;
    }
    for (const rule of blockRules) {
      if (ruleMatches(rule, parsed)) return true;
    }
    return false;
  };

  return {
    shouldBlock,
    blockRuleCount: blockRules.length,
    allowRuleCount: allowRules.length,
  };
}
