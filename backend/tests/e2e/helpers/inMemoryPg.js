'use strict';

const crypto = require('crypto');

const LAUNCH_SERVICES = [
  {
    name: 'Pressure Washing',
    description: 'High-pressure exterior cleaning for driveways, sidewalks, patios, decks, and siding.',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
  {
    name: 'Window Cleaning',
    description: 'Interior and exterior window washing, including screens and sills.',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
  {
    name: 'Junk Removal',
    description: 'Hauling and responsible disposal of unwanted furniture, appliances, yard waste, and household clutter.',
    category: 'Hauling & Cleanup',
    estimated_duration: 90,
  },
  {
    name: 'Drywall Patch & Repair',
    description: 'Patching, taping, mudding, and texture matching for drywall holes, cracks, and wall damage.',
    category: 'Interior Repair',
    estimated_duration: 120,
  },
  {
    name: 'Knob & Lock Install/Replace',
    description: 'Installation or replacement of door knobs, deadbolts, smart locks, and residential door hardware.',
    category: 'Handyman & Hardware',
    estimated_duration: 60,
  },
  {
    name: 'Tree & Bush Trimming',
    description: 'Pruning, shaping, and trimming of residential trees, shrubs, hedges, and bushes.',
    category: 'Lawn & Yard',
    estimated_duration: 120,
  },
  {
    name: 'Gutter Cleaning',
    description: 'Clearing leaves and debris from roof gutters and downspouts to ensure proper drainage.',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
];

let lastClockMs = 0;
function nextTimestamp() {
  const now = Date.now();
  lastClockMs = now > lastClockMs ? now : lastClockMs + 1;
  return new Date(lastClockMs).toISOString();
}

function deepClone(obj) {
  if (obj === null || obj === undefined || typeof obj !== 'object') return obj;
  return JSON.parse(JSON.stringify(obj));
}

function pgError(code, message, detail) {
  const err = new Error(message);
  err.code = code;
  if (detail) err.detail = detail;
  return err;
}

const SCHEMAS = {
  users: {
    columns: [
      'id', 'name', 'email', 'password_hash', 'role',
      'first_name', 'last_name', 'phone', 'address',
      'created_at', 'updated_at',
    ],
    jsonb: new Set(['address']),
    defaults: () => {
      const ts = nextTimestamp();
      return {
        id: crypto.randomUUID(),
        name: null,
        email: null,
        password_hash: null,
        role: null,
        first_name: null,
        last_name: null,
        phone: null,
        address: null,
        created_at: ts,
        updated_at: ts,
      };
    },
    notNull: ['email', 'password_hash', 'role'],
    uniques: [['id'], ['email']],
    fks: [],
    checks: [],
  },
  pros: {
    columns: [
      'user_id', 'business_name', 'license_number',
      'certificate_of_insurance', 'business_registration',
      'verified', 'rating', 'completed_jobs',
      'created_at', 'updated_at',
    ],
    jsonb: new Set([]),
    defaults: () => {
      const ts = nextTimestamp();
      return {
        user_id: null,
        business_name: null,
        license_number: null,
        certificate_of_insurance: null,
        business_registration: null,
        verified: false,
        rating: 0,
        completed_jobs: 0,
        created_at: ts,
        updated_at: ts,
      };
    },
    notNull: ['user_id'],
    uniques: [['user_id']],
    fks: [{ col: 'user_id', refTable: 'users', refCol: 'id', name: 'pros_user_id_fkey' }],
    checks: [],
  },
  homeowners: {
    columns: ['user_id', 'preferred_services', 'created_at'],
    jsonb: new Set(['preferred_services']),
    defaults: () => ({
      user_id: null,
      preferred_services: null,
      created_at: nextTimestamp(),
    }),
    notNull: ['user_id'],
    uniques: [['user_id']],
    fks: [{ col: 'user_id', refTable: 'users', refCol: 'id', name: 'homeowners_user_id_fkey' }],
    checks: [],
  },
  services: {
    columns: ['id', 'name', 'description', 'category', 'estimated_duration', 'created_at'],
    jsonb: new Set([]),
    defaults: () => ({
      id: crypto.randomUUID(),
      name: null,
      description: null,
      category: null,
      estimated_duration: null,
      created_at: nextTimestamp(),
    }),
    notNull: ['name'],
    uniques: [['id'], ['name']],
    fks: [],
    checks: [],
  },
  jobs: {
    columns: [
      'id', 'homeowner_id', 'service_id', 'title', 'description',
      'budget', 'budget_min', 'budget_max', 'location', 'status',
      'accepted_quote_id', 'assigned_pro_id',
      'agreed_amount_cents', 'platform_fee_cents', 'tip_cents',
      'pro_payout_cents', 'total_charged_cents',
      'completed_at', 'paid_at',
      'created_at', 'updated_at',
    ],
    jsonb: new Set(['location']),
    defaults: () => {
      const ts = nextTimestamp();
      return {
        id: crypto.randomUUID(),
        homeowner_id: null,
        service_id: null,
        title: null,
        description: null,
        budget: null,
        budget_min: null,
        budget_max: null,
        location: null,
        status: 'open',
        accepted_quote_id: null,
        assigned_pro_id: null,
        agreed_amount_cents: null,
        platform_fee_cents: null,
        tip_cents: null,
        pro_payout_cents: null,
        total_charged_cents: null,
        completed_at: null,
        paid_at: null,
        created_at: ts,
        updated_at: ts,
      };
    },
    notNull: ['title'],
    uniques: [['id']],
    fks: [
      { col: 'homeowner_id', refTable: 'users', refCol: 'id', name: 'jobs_homeowner_id_fkey' },
      { col: 'service_id', refTable: 'services', refCol: 'id', name: 'jobs_service_id_fkey' },
      { col: 'accepted_quote_id', refTable: 'quotes', refCol: 'id', name: 'jobs_accepted_quote_id_fkey' },
      { col: 'assigned_pro_id', refTable: 'users', refCol: 'id', name: 'jobs_assigned_pro_id_fkey' },
    ],
    checks: [],
  },
  quotes: {
    columns: [
      'id', 'job_id', 'pro_id', 'amount', 'description',
      'status', 'submitted_at', 'created_at', 'updated_at',
    ],
    jsonb: new Set([]),
    defaults: () => {
      const ts = nextTimestamp();
      return {
        id: crypto.randomUUID(),
        job_id: null,
        pro_id: null,
        amount: null,
        description: null,
        status: 'active',
        submitted_at: ts,
        created_at: ts,
        updated_at: ts,
      };
    },
    notNull: ['amount'],
    uniques: [['id'], ['job_id', 'pro_id']],
    fks: [
      { col: 'job_id', refTable: 'jobs', refCol: 'id', name: 'quotes_job_id_fkey' },
      { col: 'pro_id', refTable: 'pros', refCol: 'user_id', name: 'quotes_pro_id_fkey' },
    ],
    checks: [],
  },
  reviews: {
    columns: [
      'id', 'job_id', 'reviewer_id', 'reviewee_id',
      'rating', 'comment', 'created_at',
    ],
    jsonb: new Set([]),
    defaults: () => ({
      id: crypto.randomUUID(),
      job_id: null,
      reviewer_id: null,
      reviewee_id: null,
      rating: null,
      comment: null,
      created_at: nextTimestamp(),
    }),
    notNull: ['rating'],
    uniques: [['id'], ['job_id']],
    fks: [
      { col: 'job_id', refTable: 'jobs', refCol: 'id', name: 'reviews_job_id_fkey' },
      { col: 'reviewer_id', refTable: 'users', refCol: 'id', name: 'reviews_reviewer_id_fkey' },
      { col: 'reviewee_id', refTable: 'users', refCol: 'id', name: 'reviews_reviewee_id_fkey' },
    ],
    checks: [
      {
        name: 'reviews_rating_check',
        test: (row) => {
          const r = row.rating;
          if (typeof r === 'boolean' || r === null || r === undefined) return false;
          const n = Number(r);
          return Number.isInteger(n) && n >= 1 && n <= 5;
        },
      },
    ],
  },
};

function createEmptyState() {
  const s = {};
  for (const t of Object.keys(SCHEMAS)) {
    s[t] = [];
  }
  return s;
}

let state = createEmptyState();
const cteStack = [];

// ============================================================================
// Tokenizer
// ============================================================================
function tokenize(sql) {
  const tokens = [];
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Line comment --
    if (ch === '-' && sql[i + 1] === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // Single-quoted string
    if (ch === "'") {
      i++;
      let str = '';
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          str += "'";
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          str += sql[i++];
        }
      }
      tokens.push({ type: 'string', value: str });
      continue;
    }

    // Double-quoted identifier
    if (ch === '"') {
      i++;
      let ident = '';
      while (i < len) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          ident += '"';
          i += 2;
        } else if (sql[i] === '"') {
          i++;
          break;
        } else {
          ident += sql[i++];
        }
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }

    // Parameter $1, $2 ...
    if (ch === '$' && i + 1 < len && /\d/.test(sql[i + 1])) {
      i++;
      let num = '';
      while (i < len && /\d/.test(sql[i])) num += sql[i++];
      tokens.push({ type: 'param', value: parseInt(num, 10) });
      continue;
    }

    // Number
    if (/\d/.test(ch) || (ch === '.' && i + 1 < len && /\d/.test(sql[i + 1]))) {
      let num = '';
      while (i < len && /[\d.]/.test(sql[i])) num += sql[i++];
      tokens.push({ type: 'number', value: Number(num) });
      continue;
    }

    // Multi-char operators
    const three = sql.slice(i, i + 3);
    if (three === '->>') {
      tokens.push({ type: 'op', value: '->>' });
      i += 3;
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (['::', '!=', '<>', '<=', '>=', '||', '->'].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-char punctuation/operators
    if ('(),.;=<>+-*/%[]'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    // Word / identifier / keyword
    if (/[a-zA-Z_]/.test(ch)) {
      let word = '';
      while (i < len && /[a-zA-Z0-9_$]/.test(sql[i])) word += sql[i++];
      tokens.push({ type: 'word', value: word, upper: word.toUpperCase() });
      continue;
    }

    throw new Error(`Unexpected character '${ch}' in SQL at position ${i}: ${sql}`);
  }

  return tokens;
}

// ============================================================================
// Recursive-Descent SQL Parser
// ============================================================================
class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.pos + offset] || null;
  }

  next() {
    return this.tokens[this.pos++] || null;
  }

  eof() {
    return this.pos >= this.tokens.length;
  }

  isKw(kw, offset = 0) {
    const t = this.peek(offset);
    return t && t.type === 'word' && t.upper === kw;
  }

  isOp(op, offset = 0) {
    const t = this.peek(offset);
    return t && t.type === 'op' && t.value === op;
  }

  matchKw(kw) {
    if (this.isKw(kw)) {
      this.next();
      return true;
    }
    return false;
  }

  matchOp(op) {
    if (this.isOp(op)) {
      this.next();
      return true;
    }
    return false;
  }

  expectKw(kw) {
    if (!this.matchKw(kw)) {
      const t = this.peek();
      throw new Error(`Expected keyword ${kw}, got ${t ? t.value : 'EOF'}`);
    }
  }

  expectOp(op) {
    if (!this.matchOp(op)) {
      const t = this.peek();
      throw new Error(`Expected '${op}', got ${t ? t.value : 'EOF'}`);
    }
  }

  parseIdent() {
    const t = this.next();
    if (!t || (t.type !== 'word' && t.type !== 'ident')) {
      throw new Error(`Expected identifier, got ${t ? t.value : 'EOF'}`);
    }
    return t.value;
  }

  // ---- Expressions ----
  parseExpr() {
    return this.parseOr();
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.matchKw('OR')) {
      const right = this.parseAnd();
      left = { kind: 'binary', op: 'OR', left, right };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.matchKw('AND')) {
      const right = this.parseNot();
      left = { kind: 'binary', op: 'AND', left, right };
    }
    return left;
  }

  parseNot() {
    if (this.matchKw('NOT')) {
      return { kind: 'not', expr: this.parseNot() };
    }
    return this.parseComparison();
  }

  parseComparison() {
    let left = this.parseAdditive();

    // IS [NOT] NULL | TRUE | FALSE
    if (this.matchKw('IS')) {
      const negated = this.matchKw('NOT');
      if (this.matchKw('NULL')) {
        return { kind: 'is_null', expr: left, negated };
      }
      if (this.matchKw('TRUE')) {
        return { kind: 'is_bool', expr: left, expected: true, negated };
      }
      if (this.matchKw('FALSE')) {
        return { kind: 'is_bool', expr: left, expected: false, negated };
      }
      throw new Error('Expected NULL, TRUE, or FALSE after IS');
    }

    // [NOT] IN / LIKE / ILIKE / BETWEEN
    let negated = false;
    if (
      this.isKw('NOT') &&
      (this.isKw('IN', 1) || this.isKw('LIKE', 1) || this.isKw('ILIKE', 1) || this.isKw('BETWEEN', 1))
    ) {
      this.next();
      negated = true;
    }

    if (this.matchKw('IN')) {
      this.expectOp('(');
      if (this.isKw('SELECT') || this.isKw('WITH')) {
        const subquery = this.isKw('WITH') ? this.parseWith() : this.parseSelect();
        this.expectOp(')');
        return { kind: 'in_subquery', expr: left, subquery, negated };
      }
      const list = [];
      if (!this.isOp(')')) {
        list.push(this.parseExpr());
        while (this.matchOp(',')) {
          list.push(this.parseExpr());
        }
      }
      this.expectOp(')');
      return { kind: 'in_list', expr: left, list, negated };
    }

    if (this.matchKw('ILIKE')) {
      const right = this.parseAdditive();
      return { kind: 'like', left, right, insensitive: true, negated };
    }

    if (this.matchKw('LIKE')) {
      const right = this.parseAdditive();
      return { kind: 'like', left, right, insensitive: false, negated };
    }

    if (this.matchKw('BETWEEN')) {
      const low = this.parseAdditive();
      this.expectKw('AND');
      const high = this.parseAdditive();
      return { kind: 'between', expr: left, low, high, negated };
    }

    const t = this.peek();
    if (t && t.type === 'op' && ['=', '!=', '<>', '<', '<=', '>', '>='].includes(t.value)) {
      this.next();
      // Handle = ANY(...)
      if (this.matchKw('ANY')) {
        this.expectOp('(');
        const arrExpr = this.parseExpr();
        this.expectOp(')');
        return { kind: 'any_op', op: t.value, left, right: arrExpr };
      }
      const right = this.parseAdditive();
      return { kind: 'binary', op: t.value === '<>' ? '!=' : t.value, left, right };
    }

    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (true) {
      const t = this.peek();
      if (t && t.type === 'op' && ['+', '-', '||', '->', '->>'].includes(t.value)) {
        this.next();
        const right = this.parseMultiplicative();
        left = { kind: 'binary', op: t.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (true) {
      const t = this.peek();
      if (t && t.type === 'op' && ['*', '/', '%'].includes(t.value)) {
        this.next();
        const right = this.parseUnary();
        left = { kind: 'binary', op: t.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  parseUnary() {
    if (this.matchOp('-')) {
      return { kind: 'unary', op: '-', expr: this.parseUnary() };
    }
    if (this.matchOp('+')) {
      return this.parseUnary();
    }
    return this.parsePostfix();
  }

  parseTypeName() {
    let typeName = this.parseIdent().toLowerCase();
    // Handle multi-word PG types like "double precision", "character varying", "timestamp [with|without] time zone"
    if (typeName === 'double' && this.matchKw('PRECISION')) {
      typeName = 'double precision';
    } else if (typeName === 'character' && this.matchKw('VARYING')) {
      typeName = 'varchar';
    } else if (typeName === 'timestamp' || typeName === 'time') {
      if (this.matchOp('(')) {
        while (!this.eof() && !this.isOp(')')) this.next();
        this.expectOp(')');
      }
      if (this.matchKw('WITH')) {
        this.expectKw('TIME');
        this.expectKw('ZONE');
        typeName = typeName === 'timestamp' ? 'timestamptz' : 'timetz';
      } else if (this.matchKw('WITHOUT')) {
        this.expectKw('TIME');
        this.expectKw('ZONE');
      }
    }
    if (this.matchOp('(')) {
      while (!this.eof() && !this.isOp(')')) this.next();
      this.expectOp(')');
    }
    let isArray = false;
    while (this.matchOp('[')) {
      this.expectOp(']');
      isArray = true;
    }
    return { typeName, isArray };
  }

  parsePostfix() {
    let expr = this.parsePrimary();
    while (this.matchOp('::')) {
      const { typeName, isArray } = this.parseTypeName();
      expr = { kind: 'cast', expr, typeName, isArray };
    }
    return expr;
  }

  parsePrimary() {
    const t = this.peek();
    if (!t) throw new Error('Unexpected end of SQL expression');

    if (t.type === 'param') {
      this.next();
      return { kind: 'param', index: t.value };
    }

    if (t.type === 'number') {
      this.next();
      return { kind: 'literal', value: t.value };
    }

    if (t.type === 'string') {
      this.next();
      return { kind: 'literal', value: t.value };
    }

    if (this.matchKw('NULL')) return { kind: 'literal', value: null };
    if (this.matchKw('TRUE')) return { kind: 'literal', value: true };
    if (this.matchKw('FALSE')) return { kind: 'literal', value: false };
    if (this.matchKw('CURRENT_TIMESTAMP')) return { kind: 'now' };
    if (this.matchKw('CURRENT_DATE')) return { kind: 'current_date' };

    if (this.matchKw('INTERVAL')) {
      const specExpr = this.parsePrimary();
      let unit = null;
      const next = this.peek();
      if (
        next &&
        next.type === 'word' &&
        [
          'YEAR', 'YEARS', 'MONTH', 'MONTHS', 'WEEK', 'WEEKS',
          'DAY', 'DAYS', 'HOUR', 'HOURS', 'MINUTE', 'MINUTES',
          'SECOND', 'SECONDS', 'MILLISECOND', 'MILLISECONDS',
        ].includes(next.upper)
      ) {
        unit = this.next().value;
      }
      return { kind: 'interval', expr: specExpr, unit };
    }

    if (this.matchKw('EXISTS')) {
      this.expectOp('(');
      const subquery = this.isKw('WITH') ? this.parseWith() : this.parseSelect();
      this.expectOp(')');
      return { kind: 'exists', subquery };
    }

    if (this.matchKw('CASE')) {
      let baseExpr = null;
      if (!this.isKw('WHEN')) {
        baseExpr = this.parseExpr();
      }
      const branches = [];
      while (this.matchKw('WHEN')) {
        const when = this.parseExpr();
        this.expectKw('THEN');
        const then = this.parseExpr();
        branches.push({ when, then });
      }
      let elseExpr = null;
      if (this.matchKw('ELSE')) {
        elseExpr = this.parseExpr();
      }
      this.expectKw('END');
      return { kind: 'case', baseExpr, branches, elseExpr };
    }

    if (this.matchOp('(')) {
      if (this.isKw('SELECT') || this.isKw('WITH')) {
        const subquery = this.isKw('WITH') ? this.parseWith() : this.parseSelect();
        this.expectOp(')');
        return { kind: 'subquery', subquery };
      }
      const expr = this.parseExpr();
      this.expectOp(')');
      return expr;
    }

    if (this.matchOp('*')) {
      return { kind: 'star', table: null };
    }

    if (t.type === 'word' || t.type === 'ident') {
      const name = this.next().value;
      const upper = name.toUpperCase();

      // CAST(expr AS type)
      if (upper === 'CAST' && this.isOp('(')) {
        this.next();
        const inner = this.parseExpr();
        this.expectKw('AS');
        const { typeName, isArray } = this.parseTypeName();
        this.expectOp(')');
        return { kind: 'cast', expr: inner, typeName, isArray };
      }

      // Function call
      if (this.matchOp('(')) {
        const distinct = this.matchKw('DISTINCT');
        const args = [];
        if (!this.isOp(')')) {
          if (this.matchOp('*')) {
            args.push({ kind: 'star', table: null });
          } else {
            args.push(this.parseExpr());
            while (this.matchOp(',')) {
              args.push(this.parseExpr());
            }
          }
        }
        this.expectOp(')');
        let filter = null;
        if (this.matchKw('FILTER')) {
          this.expectOp('(');
          this.expectKw('WHERE');
          filter = this.parseExpr();
          this.expectOp(')');
        }
        return { kind: 'call', name: upper, distinct, args, filter };
      }

      // table.col or table.*
      if (this.matchOp('.')) {
        if (this.matchOp('*')) {
          return { kind: 'star', table: name };
        }
        const col = this.parseIdent();
        return { kind: 'col', table: name, col };
      }

      return { kind: 'col', table: null, col: name };
    }

    throw new Error(`Unexpected token in expression: ${t.value}`);
  }

  // ---- WITH (Non-recursive CTEs) ----
  parseWith() {
    this.expectKw('WITH');
    if (this.matchKw('RECURSIVE')) {
      throw new Error('WITH RECURSIVE CTEs are not supported in inMemoryPg');
    }

    const ctes = [];
    do {
      const name = this.parseIdent().toLowerCase();
      let columns = null;
      if (this.matchOp('(')) {
        columns = [];
        do {
          columns.push(this.parseIdent());
        } while (this.matchOp(','));
        this.expectOp(')');
      }
      this.expectKw('AS');
      if (this.isKw('NOT') && this.isKw('MATERIALIZED', 1)) {
        this.next();
        this.next();
      } else {
        this.matchKw('MATERIALIZED');
      }
      this.expectOp('(');
      const query = this.isKw('WITH') ? this.parseWith() : this.parseSelect();
      this.expectOp(')');
      ctes.push({ name, columns, query });
    } while (this.matchOp(','));

    const next = this.peek();
    if (!next || next.type !== 'word') {
      throw new Error(`Expected SELECT, INSERT, UPDATE, or DELETE after WITH clause, got ${next ? next.value : 'EOF'}`);
    }
    let main;
    switch (next.upper) {
      case 'SELECT':
        main = this.parseSelect();
        break;
      case 'INSERT':
        main = this.parseInsert();
        break;
      case 'UPDATE':
        main = this.parseUpdate();
        break;
      case 'DELETE':
        main = this.parseDelete();
        break;
      default:
        throw new Error(`Unsupported main statement after WITH clause: ${next.value}`);
    }
    return { kind: 'with', ctes, main };
  }

  // ---- SELECT ----
  parseSelect() {
    this.expectKw('SELECT');
    const distinct = this.matchKw('DISTINCT');

    const selectAliasStopKws = [
      'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'FOR', 'UNION',
      'FILTER', 'WITH', 'WITHOUT', 'TIME', 'ZONE', 'INTO', 'EXCEPT', 'INTERSECT', 'WINDOW', 'FETCH',
    ];

    const columns = [];
    do {
      const expr = this.parseExpr();
      let alias = null;
      if (expr.kind !== 'star') {
        if (this.matchKw('AS')) {
          alias = this.parseIdent();
        } else {
          const next = this.peek();
          if (
            next &&
            (next.type === 'ident' ||
              (next.type === 'word' && !selectAliasStopKws.includes(next.upper)))
          ) {
            alias = this.parseIdent();
          }
        }
      }
      columns.push({ expr, alias });
    } while (this.matchOp(','));

    let from = null;
    const joins = [];
    if (this.matchKw('FROM')) {
      from = this.parseTableRef();

      while (true) {
        let joinType = null;
        if (this.matchKw('INNER')) {
          this.expectKw('JOIN');
          joinType = 'INNER';
        } else if (this.matchKw('LEFT')) {
          this.matchKw('OUTER');
          this.expectKw('JOIN');
          joinType = 'LEFT';
        } else if (this.matchKw('RIGHT')) {
          this.matchKw('OUTER');
          this.expectKw('JOIN');
          joinType = 'RIGHT';
        } else if (this.matchKw('JOIN')) {
          joinType = 'INNER';
        } else {
          break;
        }
        const tableRef = this.parseTableRef();
        this.expectKw('ON');
        const on = this.parseExpr();
        joins.push({ type: joinType, tableRef, on });
      }
    }

    let where = null;
    if (this.matchKw('WHERE')) {
      where = this.parseExpr();
    }

    const groupBy = [];
    if (this.matchKw('GROUP')) {
      this.expectKw('BY');
      do {
        groupBy.push(this.parseExpr());
      } while (this.matchOp(','));
    }

    let having = null;
    if (this.matchKw('HAVING')) {
      having = this.parseExpr();
    }

    const orderBy = [];
    if (this.matchKw('ORDER')) {
      this.expectKw('BY');
      do {
        const expr = this.parseExpr();
        let dir = 'ASC';
        if (this.matchKw('DESC')) dir = 'DESC';
        else this.matchKw('ASC');
        let nulls = null;
        if (this.matchKw('NULLS')) {
          if (this.matchKw('FIRST')) nulls = 'FIRST';
          else if (this.matchKw('LAST')) nulls = 'LAST';
        }
        orderBy.push({ expr, dir, nulls });
      } while (this.matchOp(','));
    }

    let limit = null;
    if (this.matchKw('LIMIT')) {
      limit = this.parseExpr();
    }

    let offset = null;
    if (this.matchKw('OFFSET')) {
      offset = this.parseExpr();
    }

    // Optional locking clause: FOR UPDATE / FOR SHARE
    if (this.matchKw('FOR')) {
      this.matchKw('UPDATE') || this.matchKw('SHARE');
      this.matchKw('NOWAIT') || (this.matchKw('SKIP') && this.matchKw('LOCKED'));
    }

    return { kind: 'select', distinct, columns, from, joins, where, groupBy, having, orderBy, limit, offset };
  }

  parseTableRef() {
    if (this.matchOp('(')) {
      const subquery = this.isKw('WITH') ? this.parseWith() : this.parseSelect();
      this.expectOp(')');
      this.matchKw('AS');
      const alias = this.parseIdent();
      return { kind: 'subquery', subquery, alias };
    }

    const table = this.parseIdent().toLowerCase();
    let alias = table;
    if (this.matchKw('AS')) {
      alias = this.parseIdent();
    } else {
      const next = this.peek();
      if (
        next &&
        (next.type === 'ident' ||
          (next.type === 'word' &&
            ![
              'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'CROSS', 'FULL', 'ON', 'USING',
              'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'SET', 'RETURNING',
              'FOR', 'FROM', 'UNION', 'EXCEPT', 'INTERSECT', 'WINDOW', 'FETCH',
            ].includes(next.upper)))
      ) {
        alias = this.parseIdent();
      }
    }
    return { kind: 'table', table, alias };
  }

  // ---- INSERT ----
  parseInsert() {
    this.expectKw('INSERT');
    this.expectKw('INTO');
    const table = this.parseIdent().toLowerCase();

    const columns = [];
    if (this.matchOp('(')) {
      do {
        columns.push(this.parseIdent());
      } while (this.matchOp(','));
      this.expectOp(')');
    }

    this.expectKw('VALUES');
    const valueRows = [];
    do {
      this.expectOp('(');
      const rowExprs = [];
      if (!this.isOp(')')) {
        do {
          rowExprs.push(this.parseExpr());
        } while (this.matchOp(','));
      }
      this.expectOp(')');
      valueRows.push(rowExprs);
    } while (this.matchOp(','));

    let onConflict = null;
    if (this.matchKw('ON')) {
      this.expectKw('CONFLICT');
      const targetCols = [];
      if (this.matchOp('(')) {
        do {
          targetCols.push(this.parseIdent());
        } while (this.matchOp(','));
        this.expectOp(')');
      } else if (this.matchKw('ON')) {
        this.expectKw('CONSTRAINT');
        this.parseIdent();
      }
      this.expectKw('DO');
      if (this.matchKw('NOTHING')) {
        onConflict = { action: 'NOTHING', targetCols };
      } else {
        this.expectKw('UPDATE');
        this.expectKw('SET');
        const assignments = [];
        do {
          const col = this.parseIdent();
          this.expectOp('=');
          const expr = this.parseExpr();
          assignments.push({ col, expr });
        } while (this.matchOp(','));
        let where = null;
        if (this.matchKw('WHERE')) {
          where = this.parseExpr();
        }
        onConflict = { action: 'UPDATE', targetCols, assignments, where };
      }
    }

    let returning = null;
    if (this.matchKw('RETURNING')) {
      returning = this.parseReturningList();
    }

    return { kind: 'insert', table, columns, valueRows, onConflict, returning };
  }

  // ---- UPDATE ----
  parseUpdate() {
    this.expectKw('UPDATE');
    const tableRef = this.parseTableRef();
    this.expectKw('SET');

    const assignments = [];
    do {
      const col = this.parseIdent();
      this.expectOp('=');
      const expr = this.parseExpr();
      assignments.push({ col, expr });
    } while (this.matchOp(','));

    const from = [];
    if (this.matchKw('FROM')) {
      do {
        const ref = this.parseTableRef();
        const joins = [];
        while (true) {
          let joinType = null;
          if (this.matchKw('INNER')) {
            this.expectKw('JOIN');
            joinType = 'INNER';
          } else if (this.matchKw('LEFT')) {
            this.matchKw('OUTER');
            this.expectKw('JOIN');
            joinType = 'LEFT';
          } else if (this.matchKw('RIGHT')) {
            this.matchKw('OUTER');
            this.expectKw('JOIN');
            joinType = 'RIGHT';
          } else if (this.matchKw('JOIN')) {
            joinType = 'INNER';
          } else {
            break;
          }
          const joinRef = this.parseTableRef();
          this.expectKw('ON');
          const on = this.parseExpr();
          joins.push({ type: joinType, tableRef: joinRef, on });
        }
        from.push({ tableRef: ref, joins });
      } while (this.matchOp(','));
    }

    let where = null;
    if (this.matchKw('WHERE')) {
      where = this.parseExpr();
    }

    let returning = null;
    if (this.matchKw('RETURNING')) {
      returning = this.parseReturningList();
    }

    return { kind: 'update', tableRef, assignments, from, where, returning };
  }

  // ---- DELETE ----
  parseDelete() {
    this.expectKw('DELETE');
    this.expectKw('FROM');
    const tableRef = this.parseTableRef();

    let where = null;
    if (this.matchKw('WHERE')) {
      where = this.parseExpr();
    }

    let returning = null;
    if (this.matchKw('RETURNING')) {
      returning = this.parseReturningList();
    }

    return { kind: 'delete', tableRef, where, returning };
  }

  parseReturningList() {
    const returningAliasStopKws = [
      'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'FOR', 'UNION',
      'INTO', 'SET', 'ON', 'VALUES', 'RETURNING', 'EXCEPT', 'INTERSECT', 'FETCH',
    ];
    const items = [];
    do {
      const expr = this.parseExpr();
      let alias = null;
      if (expr.kind !== 'star') {
        if (this.matchKw('AS')) {
          alias = this.parseIdent();
        } else {
          const next = this.peek();
          if (
            next &&
            (next.type === 'ident' ||
              (next.type === 'word' && !returningAliasStopKws.includes(next.upper)))
          ) {
            alias = this.parseIdent();
          }
        }
      }
      items.push({ expr, alias });
    } while (this.matchOp(','));
    return items;
  }
}

// ============================================================================
// Expression & Query Evaluator
// ============================================================================
function hasAggregate(expr) {
  if (!expr) return false;
  switch (expr.kind) {
    case 'call':
      if (['COUNT', 'AVG', 'SUM', 'MIN', 'MAX'].includes(expr.name)) return true;
      return expr.args.some(hasAggregate);
    case 'binary':
      return hasAggregate(expr.left) || hasAggregate(expr.right);
    case 'unary':
    case 'not':
    case 'cast':
    case 'is_null':
    case 'is_bool':
      return hasAggregate(expr.expr);
    case 'case':
      return (
        hasAggregate(expr.baseExpr) ||
        expr.branches.some((b) => hasAggregate(b.when) || hasAggregate(b.then)) ||
        hasAggregate(expr.elseExpr)
      );
    case 'between':
      return hasAggregate(expr.expr) || hasAggregate(expr.low) || hasAggregate(expr.high);
    case 'like':
      return hasAggregate(expr.left) || hasAggregate(expr.right);
    case 'in_list':
      return hasAggregate(expr.expr) || expr.list.some(hasAggregate);
    default:
      return false;
  }
}

function sqlLikeToRegex(pattern, insensitive) {
  const escaped = String(pattern).replace(/[-/\\^$+?.()|[\]{}]/g, '\\$&');
  const regexStr = '^' + escaped.replace(/%/g, '.*').replace(/_/g, '.') + '$';
  return new RegExp(regexStr, insensitive ? 'is' : 's');
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function isInterval(v) {
  return Boolean(v && typeof v === 'object' && v.__pgInterval === true);
}

function parseInterval(specStr, fallbackUnit = null) {
  let text = String(specStr).trim();
  if (fallbackUnit && /^-?\d+(?:\.\d+)?$/.test(text)) {
    text = `${text} ${fallbackUnit}`;
  }

  let years = 0;
  let months = 0;
  let ms = 0;
  let matched = false;

  const partRe = /([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z]+)/g;
  let m;
  while ((m = partRe.exec(text)) !== null) {
    matched = true;
    const num = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (/^(?:y|yr|yrs|year|years)$/.test(unit)) {
      if (Number.isInteger(num)) years += num;
      else ms += num * 365.25 * 86400000;
    } else if (/^(?:mon|mons|month|months)$/.test(unit)) {
      if (Number.isInteger(num)) months += num;
      else ms += num * 30 * 86400000;
    } else if (/^(?:w|week|weeks)$/.test(unit)) {
      ms += num * 7 * 86400000;
    } else if (/^(?:d|day|days)$/.test(unit)) {
      ms += num * 86400000;
    } else if (/^(?:h|hr|hrs|hour|hours)$/.test(unit)) {
      ms += num * 3600000;
    } else if (/^(?:m|min|mins|minute|minutes)$/.test(unit)) {
      ms += num * 60000;
    } else if (/^(?:s|sec|secs|second|seconds)$/.test(unit)) {
      ms += num * 1000;
    } else if (/^(?:ms|millisecond|milliseconds)$/.test(unit)) {
      ms += num;
    } else {
      throw new Error(`Unsupported INTERVAL unit "${m[2]}" in "${specStr}"`);
    }
  }

  if (!matched) {
    const hms = text.match(/^([+-]?)(\d+):(\d+)(?::(\d+(?:\.\d+)?))?$/);
    if (hms) {
      matched = true;
      const sign = hms[1] === '-' ? -1 : 1;
      const hrs = Number(hms[2]);
      const mins = Number(hms[3]);
      const secs = hms[4] ? Number(hms[4]) : 0;
      ms = sign * (hrs * 3600000 + mins * 60000 + secs * 1000);
    }
  }

  if (!matched) {
    throw new Error(`Invalid INTERVAL specification: "${specStr}"`);
  }

  return { __pgInterval: true, years, months, ms };
}

function applyInterval(dateVal, interval, sign) {
  if (dateVal === null || dateVal === undefined) return null;
  let d;
  if (dateVal instanceof Date) {
    d = new Date(dateVal.getTime());
  } else {
    const s = String(dateVal).trim();
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
    d = new Date(normalized);
  }
  if (Number.isNaN(d.getTime())) return null;
  if (interval.years) d.setUTCFullYear(d.getUTCFullYear() + sign * interval.years);
  if (interval.months) d.setUTCMonth(d.getUTCMonth() + sign * interval.months);
  if (interval.ms) d.setTime(d.getTime() + sign * interval.ms);
  return d.toISOString();
}

function toIsoTimestampMs(val) {
  if (val instanceof Date) return val.getTime();
  if (typeof val !== 'string') return NaN;
  const s = val.trim();
  if (!ISO_DATE_RE.test(s)) return NaN;
  const normalized = s.includes(' ') ? `${s.replace(' ', 'T')}${/(?:Z|[+-]\d{2}:?\d{2})$/.test(s) ? '' : 'Z'}` : s;
  return Date.parse(normalized);
}

function compareValues(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;

  if (a instanceof Date) a = a.toISOString();
  if (b instanceof Date) b = b.toISOString();

  if (isInterval(a) && isInterval(b)) {
    const approxA = a.years * 365.25 * 86400000 + a.months * 30 * 86400000 + a.ms;
    const approxB = b.years * 365.25 * 86400000 + b.months * 30 * 86400000 + b.ms;
    return approxA < approxB ? -1 : approxA > approxB ? 1 : 0;
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return (a ? 1 : 0) - (b ? 1 : 0);
  }

  const numA = typeof a === 'number' ? a : (typeof a === 'string' && a.trim() !== '' ? Number(a) : NaN);
  const numB = typeof b === 'number' ? b : (typeof b === 'string' && b.trim() !== '' ? Number(b) : NaN);
  if (!Number.isNaN(numA) && !Number.isNaN(numB)) {
    return numA < numB ? -1 : numA > numB ? 1 : 0;
  }

  if (typeof a === 'string' && typeof b === 'string') {
    const ta = toIsoTimestampMs(a);
    const tb = toIsoTimestampMs(b);
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) {
      return ta < tb ? -1 : ta > tb ? 1 : 0;
    }
  }

  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function castValue(val, typeName) {
  if (val === null || val === undefined) return null;
  switch (typeName) {
    case 'int':
    case 'int4':
    case 'int8':
    case 'integer':
    case 'bigint':
    case 'smallint': {
      const n = parseInt(val, 10);
      return Number.isNaN(n) ? null : n;
    }
    case 'numeric':
    case 'decimal':
    case 'float':
    case 'float4':
    case 'float8':
    case 'real':
    case 'double precision': {
      const n = Number(val);
      return Number.isNaN(n) ? null : n;
    }
    case 'text':
    case 'varchar':
    case 'char':
    case 'uuid':
      return String(val);
    case 'bool':
    case 'boolean':
      if (typeof val === 'boolean') return val;
      return ['true', 't', '1', 'yes'].includes(String(val).toLowerCase());
    case 'json':
    case 'jsonb':
      if (typeof val === 'string') {
        try {
          return JSON.parse(val);
        } catch {
          throw pgError('22P02', `invalid input syntax for type json: "${val}"`);
        }
      }
      return deepClone(val);
    case 'date': {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? String(val) : d.toISOString().slice(0, 10);
    }
    case 'timestamp':
    case 'timestamptz': {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
    }
    case 'time':
    case 'timetz': {
      const d = new Date(val);
      return Number.isNaN(d.getTime()) ? String(val) : d.toISOString().slice(11, 23);
    }
    case 'interval':
      return isInterval(val) ? val : parseInterval(String(val));
    default:
      return val;
  }
}

function resolveCol(ctx, table, col) {
  if (!ctx) return undefined;

  if (table) {
    const key = Object.keys(ctx.sources).find((k) => k.toLowerCase() === table.toLowerCase());
    if (key !== undefined) {
      const row = ctx.sources[key];
      if (!row) return null;
      return Object.prototype.hasOwnProperty.call(row, col) ? row[col] : null;
    }
    if (ctx.outerCtx) return resolveCol(ctx.outerCtx, table, col);
    return undefined;
  }

  for (const key of ctx.order) {
    const row = ctx.sources[key];
    if (row && Object.prototype.hasOwnProperty.call(row, col)) {
      return row[col];
    }
  }
  if (ctx.outerCtx) return resolveCol(ctx.outerCtx, null, col);
  return undefined;
}

function evalExpr(expr, ctx, params, groupRows = null) {
  if (!expr) return null;

  switch (expr.kind) {
    case 'literal':
      return expr.value;

    case 'param': {
      const idx = expr.index - 1;
      if (idx < 0 || idx >= params.length) return null;
      return params[idx] === undefined ? null : params[idx];
    }

    case 'now':
      return nextTimestamp();

    case 'current_date':
      return new Date().toISOString().slice(0, 10);

    case 'col': {
      const val = resolveCol(ctx, expr.table, expr.col);
      return val === undefined ? null : val;
    }

    case 'interval': {
      const raw = evalExpr(expr.expr, ctx, params, groupRows);
      if (raw === null || raw === undefined) return null;
      return parseInterval(String(raw), expr.unit);
    }

    case 'cast': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      if (expr.isArray) {
        if (v === null || v === undefined) return null;
        let arr = v;
        if (typeof arr === 'string') {
          const s = arr.trim();
          if (s.startsWith('{') && s.endsWith('}')) {
            const inner = s.slice(1, -1).trim();
            if (inner === '') {
              arr = [];
            } else {
              arr = [];
              let cur = '';
              let inQuotes = false;
              for (let idx = 0; idx < inner.length; idx++) {
                const c = inner[idx];
                if (inQuotes) {
                  if (c === '\\' && idx + 1 < inner.length) {
                    cur += inner[++idx];
                  } else if (c === '"') {
                    inQuotes = false;
                  } else {
                    cur += c;
                  }
                } else if (c === '"') {
                  inQuotes = true;
                } else if (c === ',') {
                  arr.push(cur === 'NULL' ? null : cur);
                  cur = '';
                } else {
                  cur += c;
                }
              }
              arr.push(cur === 'NULL' ? null : cur);
            }
          }
        }
        if (Array.isArray(arr)) {
          return arr.map((el) => castValue(el, expr.typeName));
        }
        return [castValue(arr, expr.typeName)];
      }
      return castValue(v, expr.typeName);
    }

    case 'unary': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      if (v === null || v === undefined) return null;
      if (isInterval(v)) {
        return expr.op === '-'
          ? { __pgInterval: true, years: -v.years, months: -v.months, ms: -v.ms }
          : v;
      }
      return expr.op === '-' ? -Number(v) : Number(v);
    }

    case 'not': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      if (v === null || v === undefined) return false;
      return !v;
    }

    case 'is_null': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      const isNull = v === null || v === undefined;
      return expr.negated ? !isNull : isNull;
    }

    case 'is_bool': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      const matches = Boolean(v) === expr.expected && v !== null && v !== undefined;
      return expr.negated ? !matches : matches;
    }

    case 'like': {
      const l = evalExpr(expr.left, ctx, params, groupRows);
      const r = evalExpr(expr.right, ctx, params, groupRows);
      if (l === null || l === undefined || r === null || r === undefined) return false;
      const re = sqlLikeToRegex(r, expr.insensitive);
      const res = re.test(String(l));
      return expr.negated ? !res : res;
    }

    case 'between': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      const low = evalExpr(expr.low, ctx, params, groupRows);
      const high = evalExpr(expr.high, ctx, params, groupRows);
      if (v === null || low === null || high === null) return false;
      const res = compareValues(v, low) >= 0 && compareValues(v, high) <= 0;
      return expr.negated ? !res : res;
    }

    case 'in_list': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      if (v === null || v === undefined) return false;
      const vals = expr.list.map((e) => evalExpr(e, ctx, params, groupRows));
      const found = vals.some((item) => item !== null && item !== undefined && compareValues(v, item) === 0);
      return expr.negated ? !found : found;
    }

    case 'in_subquery': {
      const v = evalExpr(expr.expr, ctx, params, groupRows);
      if (v === null || v === undefined) return false;
      const subRes = executeQueryNode(expr.subquery, params, ctx);
      const vals = subRes.rows.map((r) => Object.values(r)[0]);
      const found = vals.some((item) => item !== null && item !== undefined && compareValues(v, item) === 0);
      return expr.negated ? !found : found;
    }

    case 'any_op': {
      const l = evalExpr(expr.left, ctx, params, groupRows);
      const r = evalExpr(expr.right, ctx, params, groupRows);
      if (!Array.isArray(r) || l === null || l === undefined) return false;
      return r.some((item) => evalBinaryOp(expr.op === '<>' ? '!=' : expr.op, l, item));
    }

    case 'exists': {
      const subRes = executeQueryNode(expr.subquery, params, ctx);
      return subRes.rows.length > 0;
    }

    case 'subquery': {
      const subRes = executeQueryNode(expr.subquery, params, ctx);
      if (subRes.rows.length === 0) return null;
      const firstRow = subRes.rows[0];
      const keys = Object.keys(firstRow);
      return keys.length > 0 ? firstRow[keys[0]] : null;
    }

    case 'case': {
      const base = expr.baseExpr ? evalExpr(expr.baseExpr, ctx, params, groupRows) : null;
      for (const b of expr.branches) {
        const cond = evalExpr(b.when, ctx, params, groupRows);
        const matched = expr.baseExpr ? compareValues(base, cond) === 0 : Boolean(cond);
        if (matched) {
          return evalExpr(b.then, ctx, params, groupRows);
        }
      }
      return expr.elseExpr ? evalExpr(expr.elseExpr, ctx, params, groupRows) : null;
    }

    case 'binary': {
      if (expr.op === 'AND') {
        const l = evalExpr(expr.left, ctx, params, groupRows);
        if (!l) return false;
        return Boolean(evalExpr(expr.right, ctx, params, groupRows));
      }
      if (expr.op === 'OR') {
        const l = evalExpr(expr.left, ctx, params, groupRows);
        if (l) return true;
        return Boolean(evalExpr(expr.right, ctx, params, groupRows));
      }
      const l = evalExpr(expr.left, ctx, params, groupRows);
      const r = evalExpr(expr.right, ctx, params, groupRows);
      return evalBinaryOp(expr.op, l, r);
    }

    case 'call':
      return evalFunction(expr, ctx, params, groupRows);

    default:
      throw new Error(`Unsupported AST node: ${expr.kind}`);
  }
}

function evalBinaryOp(op, l, r) {
  if (op === '->' || op === '->>') {
    if (l === null || l === undefined) return null;
    let obj = l;
    if (typeof obj === 'string') {
      try {
        obj = JSON.parse(obj);
      } catch {
        return null;
      }
    }
    if (typeof obj !== 'object' || obj === null) return null;
    const val = obj[r];
    if (val === undefined || val === null) return null;
    return op === '->>' ? (typeof val === 'object' ? JSON.stringify(val) : String(val)) : val;
  }

  if (op === '||') {
    if (l === null || l === undefined || r === null || r === undefined) return null;
    return String(l) + String(r);
  }

  if (l === null || l === undefined || r === null || r === undefined) {
    if (['=', '!=', '<', '<=', '>', '>='].includes(op)) return false;
    return null;
  }

  switch (op) {
    case '=':
      return compareValues(l, r) === 0;
    case '!=':
      return compareValues(l, r) !== 0;
    case '<':
      return compareValues(l, r) < 0;
    case '<=':
      return compareValues(l, r) <= 0;
    case '>':
      return compareValues(l, r) > 0;
    case '>=':
      return compareValues(l, r) >= 0;
    case '+':
      if (isInterval(l) && isInterval(r)) {
        return { __pgInterval: true, years: l.years + r.years, months: l.months + r.months, ms: l.ms + r.ms };
      }
      if (isInterval(r)) return applyInterval(l, r, 1);
      if (isInterval(l)) return applyInterval(r, l, 1);
      return Number(l) + Number(r);
    case '-':
      if (isInterval(l) && isInterval(r)) {
        return { __pgInterval: true, years: l.years - r.years, months: l.months - r.months, ms: l.ms - r.ms };
      }
      if (isInterval(r)) return applyInterval(l, r, -1);
      if (Number.isNaN(Number(l)) || Number.isNaN(Number(r))) {
        const tl = toIsoTimestampMs(l);
        const tr = toIsoTimestampMs(r);
        if (!Number.isNaN(tl) && !Number.isNaN(tr)) {
          return { __pgInterval: true, years: 0, months: 0, ms: tl - tr };
        }
      }
      return Number(l) - Number(r);
    case '*':
      return Number(l) * Number(r);
    case '/':
      return Number(r) === 0 ? null : Number(l) / Number(r);
    case '%':
      return Number(r) === 0 ? null : Number(l) % Number(r);
    default:
      throw new Error(`Unsupported binary operator: ${op}`);
  }
}

function evalFunction(expr, ctx, params, groupRows) {
  const name = expr.name;
  const rows = groupRows || [ctx];

  // Aggregate functions
  if (['COUNT', 'AVG', 'SUM', 'MIN', 'MAX'].includes(name)) {
    let aggRows = rows.filter(Boolean);
    if (expr.filter) {
      aggRows = aggRows.filter((r) => Boolean(evalExpr(expr.filter, r, params, null)));
    }

    if (name === 'COUNT') {
      if (expr.args.length === 1 && expr.args[0].kind === 'star') {
        return aggRows.length;
      }
      const vals = aggRows
        .map((r) => evalExpr(expr.args[0], r, params, null))
        .filter((v) => v !== null && v !== undefined);
      if (expr.distinct) {
        return new Set(vals.map((v) => JSON.stringify(v))).size;
      }
      return vals.length;
    }

    const vals = aggRows
      .map((r) => evalExpr(expr.args[0], r, params, null))
      .filter((v) => v !== null && v !== undefined);

    if (vals.length === 0) return null;

    if (name === 'SUM') {
      return vals.reduce((acc, v) => acc + Number(v), 0);
    }
    if (name === 'AVG') {
      const sum = vals.reduce((acc, v) => acc + Number(v), 0);
      return sum / vals.length;
    }
    if (name === 'MIN') {
      return vals.reduce((min, v) => (compareValues(v, min) < 0 ? v : min), vals[0]);
    }
    if (name === 'MAX') {
      return vals.reduce((max, v) => (compareValues(v, max) > 0 ? v : max), vals[0]);
    }
  }

  // Scalar functions
  switch (name) {
    case 'NOW':
      return nextTimestamp();
    case 'GEN_RANDOM_UUID':
      return crypto.randomUUID();
    case 'COALESCE': {
      for (const arg of expr.args) {
        const v = evalExpr(arg, ctx, params, groupRows);
        if (v !== null && v !== undefined) return v;
      }
      return null;
    }
    case 'NULLIF': {
      const a = evalExpr(expr.args[0], ctx, params, groupRows);
      const b = evalExpr(expr.args[1], ctx, params, groupRows);
      if (a === null || a === undefined) return null;
      return compareValues(a, b) === 0 ? null : a;
    }
    case 'CONCAT': {
      return expr.args
        .map((a) => evalExpr(a, ctx, params, groupRows))
        .filter((v) => v !== null && v !== undefined)
        .map(String)
        .join('');
    }
    case 'LOWER': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      return v === null || v === undefined ? null : String(v).toLowerCase();
    }
    case 'UPPER': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      return v === null || v === undefined ? null : String(v).toUpperCase();
    }
    case 'TRIM': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      return v === null || v === undefined ? null : String(v).trim();
    }
    case 'DATE': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      if (v === null || v === undefined) return null;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toISOString().slice(0, 10);
    }
    case 'ROUND': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      if (v === null || v === undefined) return null;
      const decimals = expr.args[1] ? Number(evalExpr(expr.args[1], ctx, params, groupRows)) : 0;
      const factor = Math.pow(10, decimals);
      return Math.round((Number(v) + Number.EPSILON) * factor) / factor;
    }
    case 'ABS': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      return v === null || v === undefined ? null : Math.abs(Number(v));
    }
    case 'GREATEST': {
      const vals = expr.args
        .map((a) => evalExpr(a, ctx, params, groupRows))
        .filter((v) => v !== null && v !== undefined);
      if (vals.length === 0) return null;
      return vals.reduce((m, v) => (compareValues(v, m) > 0 ? v : m), vals[0]);
    }
    case 'LEAST': {
      const vals = expr.args
        .map((a) => evalExpr(a, ctx, params, groupRows))
        .filter((v) => v !== null && v !== undefined);
      if (vals.length === 0) return null;
      return vals.reduce((m, v) => (compareValues(v, m) < 0 ? v : m), vals[0]);
    }
    case 'JSONB_BUILD_OBJECT': {
      const obj = {};
      for (let i = 0; i + 1 < expr.args.length; i += 2) {
        const k = evalExpr(expr.args[i], ctx, params, groupRows);
        const v = evalExpr(expr.args[i + 1], ctx, params, groupRows);
        obj[String(k)] = v;
      }
      return obj;
    }
    case 'TO_JSONB': {
      const v = evalExpr(expr.args[0], ctx, params, groupRows);
      return deepClone(v);
    }
    default:
      throw new Error(`Unsupported SQL function: ${name}`);
  }
}

// ============================================================================
// Constraint Validation & Row Normalization
// ============================================================================
function normalizeRow(tableName, row) {
  const schema = SCHEMAS[tableName];
  if (!schema) return row;

  const normalized = { ...row };
  for (const col of schema.jsonb) {
    const val = normalized[col];
    if (val === null || val === undefined) {
      normalized[col] = null;
    } else if (typeof val === 'string') {
      try {
        normalized[col] = JSON.parse(val);
      } catch {
        throw pgError('22P02', `invalid input syntax for type json: "${val}"`);
      }
    } else if (typeof val === 'object') {
      normalized[col] = deepClone(val);
    }
  }

  // Coerce numeric fields cleanly if numeric strings are stored
  if (tableName === 'pros') {
    if (normalized.rating !== null && normalized.rating !== undefined) {
      normalized.rating = Number(normalized.rating);
    }
    if (normalized.completed_jobs !== null && normalized.completed_jobs !== undefined) {
      normalized.completed_jobs = Number(normalized.completed_jobs);
    }
    if (normalized.verified !== null && normalized.verified !== undefined) {
      normalized.verified = Boolean(normalized.verified);
    }
  }
  if (tableName === 'reviews' && normalized.rating !== null && normalized.rating !== undefined) {
    // Preserve non-integer values so CHECK constraint 23514 rejects 4.5 or 'abc'
    const n = Number(normalized.rating);
    if (!Number.isNaN(n) && typeof normalized.rating !== 'boolean') {
      normalized.rating = n;
    }
  }
  if (tableName === 'quotes' && normalized.amount !== null && normalized.amount !== undefined) {
    normalized.amount = Number(normalized.amount);
  }
  if (tableName === 'jobs') {
    for (const numCol of ['budget', 'budget_min', 'budget_max', 'agreed_amount_cents', 'platform_fee_cents', 'tip_cents', 'pro_payout_cents', 'total_charged_cents']) {
      if (normalized[numCol] !== null && normalized[numCol] !== undefined) {
        normalized[numCol] = Number(normalized[numCol]);
      }
    }
  }

  return normalized;
}

function validateConstraints(tableName, row, ignoreIndex = -1) {
  const schema = SCHEMAS[tableName];
  if (!schema) return;

  // NOT NULL
  for (const col of schema.notNull) {
    if (row[col] === null || row[col] === undefined) {
      throw pgError('23502', `null value in column "${col}" of relation "${tableName}" violates not-null constraint`);
    }
  }

  // CHECK constraints
  for (const chk of schema.checks) {
    if (!chk.test(row)) {
      throw pgError('23514', `new row for relation "${tableName}" violates check constraint "${chk.name}"`);
    }
  }

  // FOREIGN KEYS
  for (const fk of schema.fks) {
    const val = row[fk.col];
    if (val === null || val === undefined) continue;
    const parentRows = state[fk.refTable] || [];
    const exists = parentRows.some((pr) => compareValues(pr[fk.refCol], val) === 0);
    if (!exists) {
      throw pgError(
        '23503',
        `insert or update on table "${tableName}" violates foreign key constraint "${fk.name}"`,
        `Key (${fk.col})=(${val}) is not present in table "${fk.refTable}".`
      );
    }
  }

  // UNIQUE constraints
  const existingRows = state[tableName] || [];
  for (const cols of schema.uniques) {
    const allPresent = cols.every((c) => row[c] !== null && row[c] !== undefined);
    if (!allPresent) continue;
    for (let idx = 0; idx < existingRows.length; idx++) {
      if (idx === ignoreIndex) continue;
      const other = existingRows[idx];
      const dup = cols.every((c) => compareValues(other[c], row[c]) === 0);
      if (dup) {
        throw pgError(
          '23505',
          `duplicate key value violates unique constraint "${tableName}_${cols.join('_')}_key"`,
          `Key (${cols.join(', ')})=(${cols.map((c) => row[c]).join(', ')}) already exists.`
        );
      }
    }
  }
}

function findConflictIndex(tableName, row, targetCols) {
  const schema = SCHEMAS[tableName];
  const rows = state[tableName] || [];
  const checkSets = targetCols && targetCols.length > 0 ? [targetCols] : schema.uniques;

  for (const cols of checkSets) {
    const allPresent = cols.every((c) => row[c] !== null && row[c] !== undefined);
    if (!allPresent) continue;
    const idx = rows.findIndex((existing) => cols.every((c) => compareValues(existing[c], row[c]) === 0));
    if (idx !== -1) return idx;
  }
  return -1;
}

function projectReturning(returning, tableName, row, params, alias = tableName, extraSources = null) {
  if (!returning) return null;
  const sources = { ...(extraSources || {}), [tableName]: row, [alias]: row };
  const order = [alias];
  if (alias !== tableName) order.push(tableName);
  if (extraSources) {
    for (const k of Object.keys(extraSources)) {
      if (!order.includes(k)) order.push(k);
    }
  }
  const ctx = { sources, order, outerCtx: null };
  const out = {};
  for (const item of returning) {
    if (item.expr.kind === 'star') {
      if (item.expr.table) {
        const k = Object.keys(sources).find((s) => s.toLowerCase() === item.expr.table.toLowerCase());
        if (k && sources[k]) {
          Object.assign(out, deepClone(sources[k]));
        }
      } else {
        Object.assign(out, deepClone(row));
      }
    } else {
      const key = item.alias || deriveColumnName(item.expr);
      out[key] = deepClone(evalExpr(item.expr, ctx, params, null));
    }
  }
  return out;
}

function deriveColumnName(expr) {
  if (expr.kind === 'col') return expr.col;
  if (expr.kind === 'call') return expr.name.toLowerCase();
  if (expr.kind === 'cast') return deriveColumnName(expr.expr);
  return '?column?';
}

function makeNullRowForColumns(columns) {
  const obj = {};
  for (const col of columns) obj[col] = null;
  return obj;
}

function lookupCte(tableName) {
  const lower = tableName.toLowerCase();
  for (let i = cteStack.length - 1; i >= 0; i--) {
    if (cteStack[i].has(lower)) {
      return cteStack[i].get(lower);
    }
  }
  return null;
}

function deriveTableRefColumns(ref) {
  if (!ref) return [];
  if (ref.kind === 'subquery') {
    return deriveSelectColumns(ref.subquery);
  }
  const cte = lookupCte(ref.table);
  if (cte) return cte.columns.slice();
  const schema = SCHEMAS[ref.table];
  return schema ? schema.columns.slice() : [];
}

function deriveSelectColumns(query) {
  if (!query) return [];
  if (query.kind === 'with') {
    return deriveSelectColumns(query.main);
  }
  if (query.kind !== 'select') return [];

  const refs = [];
  if (query.from) refs.push(query.from);
  for (const j of query.joins || []) {
    if (j.tableRef) refs.push(j.tableRef);
  }

  const cols = [];
  const seen = new Set();
  const add = (c) => {
    if (!seen.has(c)) {
      seen.add(c);
      cols.push(c);
    }
  };

  for (const colItem of query.columns) {
    if (colItem.expr.kind === 'star') {
      if (colItem.expr.table) {
        const ref = refs.find((r) => r.alias.toLowerCase() === colItem.expr.table.toLowerCase());
        for (const c of deriveTableRefColumns(ref)) add(c);
      } else {
        for (const ref of refs) {
          for (const c of deriveTableRefColumns(ref)) add(c);
        }
      }
    } else {
      add(colItem.alias || deriveColumnName(colItem.expr));
    }
  }
  return cols;
}

function executeQueryNode(node, params, outerCtx = null) {
  if (node.kind === 'with') {
    return executeWith(node, params, outerCtx);
  }
  return executeSelect(node, params, outerCtx);
}

function resolveTableRef(tableRef, params, outerCtx) {
  if (tableRef.kind === 'subquery') {
    const res = executeQueryNode(tableRef.subquery, params, outerCtx);
    const columns = res.rows.length > 0 ? Object.keys(res.rows[0]) : deriveSelectColumns(tableRef.subquery);
    return { rows: res.rows, columns, alias: tableRef.alias };
  }

  const cte = lookupCte(tableRef.table);
  if (cte) {
    return { rows: cte.rows, columns: cte.columns, alias: tableRef.alias };
  }

  const baseRows = state[tableRef.table];
  const schema = SCHEMAS[tableRef.table];
  if (!baseRows || !schema) {
    throw new Error(`Unknown table: ${tableRef.table}`);
  }
  return { rows: baseRows, columns: schema.columns, alias: tableRef.alias };
}

function applyJoins(initialContexts, aliasColumns, joins, params, outerCtx) {
  let contexts = initialContexts;
  for (const join of joins) {
    const rightResolved = resolveTableRef(join.tableRef, params, outerCtx);
    const joinAlias = rightResolved.alias;
    const joinRows = rightResolved.rows;
    const joinColumns = rightResolved.columns;

    const nextContexts = [];
    if (join.type === 'RIGHT') {
      const leftAliases = Array.from(aliasColumns.keys());
      for (const rightRow of joinRows) {
        let matched = false;
        for (const leftCtx of contexts) {
          const merged = {
            sources: { ...leftCtx.sources, [joinAlias]: rightRow },
            order: [...leftCtx.order, joinAlias],
            outerCtx,
          };
          if (evalExpr(join.on, merged, params, null)) {
            nextContexts.push(merged);
            matched = true;
          }
        }
        if (!matched) {
          const nullLeftSources = {};
          for (const la of leftAliases) {
            nullLeftSources[la] = makeNullRowForColumns(aliasColumns.get(la));
          }
          nextContexts.push({
            sources: { ...nullLeftSources, [joinAlias]: rightRow },
            order: [...leftAliases, joinAlias],
            outerCtx,
          });
        }
      }
    } else {
      for (const leftCtx of contexts) {
        let matched = false;
        for (const rightRow of joinRows) {
          const merged = {
            sources: { ...leftCtx.sources, [joinAlias]: rightRow },
            order: [...leftCtx.order, joinAlias],
            outerCtx,
          };
          if (evalExpr(join.on, merged, params, null)) {
            nextContexts.push(merged);
            matched = true;
          }
        }
        if (!matched && join.type === 'LEFT') {
          nextContexts.push({
            sources: { ...leftCtx.sources, [joinAlias]: makeNullRowForColumns(joinColumns) },
            order: [...leftCtx.order, joinAlias],
            outerCtx,
          });
        }
      }
    }
    aliasColumns.set(joinAlias, joinColumns);
    contexts = nextContexts;
  }
  return contexts;
}

// ============================================================================
// Statement Executors
// ============================================================================
function executeWith(stmt, params, outerCtx = null) {
  const scope = new Map();
  cteStack.push(scope);
  try {
    for (const cte of stmt.ctes) {
      const res = executeQueryNode(cte.query, params, outerCtx);
      let rows = res.rows;
      let columns = rows.length > 0 ? Object.keys(rows[0]) : deriveSelectColumns(cte.query);
      if (cte.columns && cte.columns.length > 0) {
        columns = cte.columns.slice();
        rows = rows.map((r) => {
          const vals = Object.values(r);
          const renamed = {};
          for (let i = 0; i < cte.columns.length; i++) {
            renamed[cte.columns[i]] = i < vals.length ? vals[i] : null;
          }
          return renamed;
        });
      }
      scope.set(cte.name, { rows, columns });
    }

    switch (stmt.main.kind) {
      case 'select':
        return executeSelect(stmt.main, params, outerCtx);
      case 'insert':
        return executeInsert(stmt.main, params);
      case 'update':
        return executeUpdate(stmt.main, params);
      case 'delete':
        return executeDelete(stmt.main, params);
      default:
        throw new Error(`Unsupported main statement in WITH: ${stmt.main.kind}`);
    }
  } finally {
    cteStack.pop();
  }
}

function executeInsert(stmt, params) {
  const tableName = stmt.table;
  const schema = SCHEMAS[tableName];
  if (!schema) throw new Error(`Unknown table: ${tableName}`);

  const cols = stmt.columns.length > 0 ? stmt.columns : schema.columns;
  const returnedRows = [];
  let affected = 0;

  for (const valueExprs of stmt.valueRows) {
    const baseRow = schema.defaults();
    const evalCtx = { sources: {}, order: [], outerCtx: null };

    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      if (!schema.columns.includes(col)) {
        schema.columns.push(col);
      }
      baseRow[col] = evalExpr(valueExprs[i], evalCtx, params, null);
    }

    const candidate = normalizeRow(tableName, baseRow);

    if (stmt.onConflict) {
      const conflictIdx = findConflictIndex(tableName, candidate, stmt.onConflict.targetCols);
      if (conflictIdx !== -1) {
        if (stmt.onConflict.action === 'NOTHING') {
          continue;
        }
        if (stmt.onConflict.action === 'UPDATE') {
          const existing = deepClone(state[tableName][conflictIdx]);
          const updateCtx = {
            sources: {
              [tableName]: existing,
              excluded: candidate,
              EXCLUDED: candidate,
            },
            order: [tableName],
            outerCtx: null,
          };
          if (stmt.onConflict.where && !evalExpr(stmt.onConflict.where, updateCtx, params, null)) {
            continue;
          }
          const updated = deepClone(existing);
          for (const a of stmt.onConflict.assignments) {
            updated[a.col] = evalExpr(a.expr, updateCtx, params, null);
          }
          const finalRow = normalizeRow(tableName, updated);
          validateConstraints(tableName, finalRow, conflictIdx);
          state[tableName][conflictIdx] = finalRow;
          affected++;
          if (stmt.returning) {
            returnedRows.push(projectReturning(stmt.returning, tableName, finalRow, params));
          }
          continue;
        }
      }
    }

    validateConstraints(tableName, candidate, -1);
    state[tableName].push(candidate);
    affected++;
    if (stmt.returning) {
      returnedRows.push(projectReturning(stmt.returning, tableName, candidate, params));
    }
  }

  return { rows: returnedRows, rowCount: affected, command: 'INSERT' };
}

function executeUpdate(stmt, params) {
  const tableName = stmt.tableRef.table;
  const alias = stmt.tableRef.alias;
  const schema = SCHEMAS[tableName];
  if (!schema) throw new Error(`Unknown table: ${tableName}`);

  const rows = state[tableName];
  const returnedRows = [];
  let affected = 0;

  if (stmt.from && stmt.from.length > 0) {
    let fromContexts = [{ sources: {}, order: [], outerCtx: null }];
    for (const fromItem of stmt.from) {
      const baseResolved = resolveTableRef(fromItem.tableRef, params, null);
      const itemAliasCols = new Map([[baseResolved.alias, baseResolved.columns]]);
      let itemContexts = baseResolved.rows.map((row) => ({
        sources: { [baseResolved.alias]: row },
        order: [baseResolved.alias],
        outerCtx: null,
      }));
      if (fromItem.joins && fromItem.joins.length > 0) {
        itemContexts = applyJoins(itemContexts, itemAliasCols, fromItem.joins, params, null);
      }
      const nextFromContexts = [];
      for (const prev of fromContexts) {
        for (const ic of itemContexts) {
          nextFromContexts.push({
            sources: { ...prev.sources, ...ic.sources },
            order: [...prev.order, ...ic.order],
            outerCtx: null,
          });
        }
      }
      fromContexts = nextFromContexts;
    }

    for (let i = 0; i < rows.length; i++) {
      const existing = rows[i];
      for (const fromCtx of fromContexts) {
        const ctx = {
          sources:
            alias === tableName
              ? { ...fromCtx.sources, [tableName]: existing }
              : { ...fromCtx.sources, [tableName]: existing, [alias]: existing },
          order: [alias, ...fromCtx.order],
          outerCtx: null,
        };

        if (stmt.where && !evalExpr(stmt.where, ctx, params, null)) {
          continue;
        }

        const updated = deepClone(existing);
        for (const a of stmt.assignments) {
          if (!schema.columns.includes(a.col)) {
            schema.columns.push(a.col);
          }
          updated[a.col] = evalExpr(a.expr, ctx, params, null);
        }

        const finalRow = normalizeRow(tableName, updated);
        validateConstraints(tableName, finalRow, i);
        rows[i] = finalRow;
        affected++;

        if (stmt.returning) {
          returnedRows.push(projectReturning(stmt.returning, tableName, finalRow, params, alias, fromCtx.sources));
        }
        break;
      }
    }

    return { rows: returnedRows, rowCount: affected, command: 'UPDATE' };
  }

  for (let i = 0; i < rows.length; i++) {
    const existing = rows[i];
    const ctx = {
      sources: alias === tableName ? { [tableName]: existing } : { [alias]: existing, [tableName]: existing },
      order: [alias],
      outerCtx: null,
    };

    if (stmt.where && !evalExpr(stmt.where, ctx, params, null)) {
      continue;
    }

    const updated = deepClone(existing);
    for (const a of stmt.assignments) {
      if (!schema.columns.includes(a.col)) {
        schema.columns.push(a.col);
      }
      updated[a.col] = evalExpr(a.expr, ctx, params, null);
    }

    const finalRow = normalizeRow(tableName, updated);
    validateConstraints(tableName, finalRow, i);
    rows[i] = finalRow;
    affected++;

    if (stmt.returning) {
      returnedRows.push(projectReturning(stmt.returning, tableName, finalRow, params, alias, null));
    }
  }

  return { rows: returnedRows, rowCount: affected, command: 'UPDATE' };
}

function executeDelete(stmt, params) {
  const tableName = stmt.tableRef.table;
  const alias = stmt.tableRef.alias;
  if (!SCHEMAS[tableName]) throw new Error(`Unknown table: ${tableName}`);

  const rows = state[tableName];
  const kept = [];
  const returnedRows = [];
  let affected = 0;

  for (const row of rows) {
    const ctx = {
      sources: alias === tableName ? { [tableName]: row } : { [alias]: row, [tableName]: row },
      order: [alias],
      outerCtx: null,
    };

    if (stmt.where && !evalExpr(stmt.where, ctx, params, null)) {
      kept.push(row);
      continue;
    }

    affected++;
    if (stmt.returning) {
      returnedRows.push(projectReturning(stmt.returning, tableName, row, params, alias, null));
    }
  }

  state[tableName] = kept;
  return { rows: returnedRows, rowCount: affected, command: 'DELETE' };
}

function executeSelect(stmt, params, outerCtx = null) {
  let contexts = [];

  if (!stmt.from) {
    contexts = [{ sources: {}, order: [], outerCtx }];
  } else {
    const baseResolved = resolveTableRef(stmt.from, params, outerCtx);
    const aliasColumns = new Map([[baseResolved.alias, baseResolved.columns]]);
    contexts = baseResolved.rows.map((row) => ({
      sources: { [baseResolved.alias]: row },
      order: [baseResolved.alias],
      outerCtx,
    }));

    if (stmt.joins.length > 0) {
      contexts = applyJoins(contexts, aliasColumns, stmt.joins, params, outerCtx);
    }
  }

  // WHERE filter
  if (stmt.where) {
    contexts = contexts.filter((ctx) => Boolean(evalExpr(stmt.where, ctx, params, null)));
  }

  // GROUP BY or implicit aggregate
  const selectHasAgg = stmt.columns.some((c) => hasAggregate(c.expr));
  const needsGrouping = stmt.groupBy.length > 0 || selectHasAgg;

  let grouped = [];
  if (needsGrouping) {
    if (stmt.groupBy.length === 0) {
      grouped = [{ rep: contexts[0] || { sources: {}, order: [], outerCtx }, rows: contexts }];
    } else {
      const resolvedGroupBy = stmt.groupBy.map((g) => {
        if (
          g.kind === 'literal' &&
          typeof g.value === 'number' &&
          Number.isInteger(g.value) &&
          g.value >= 1 &&
          g.value <= stmt.columns.length &&
          stmt.columns[g.value - 1].expr.kind !== 'star'
        ) {
          return stmt.columns[g.value - 1].expr;
        }
        return g;
      });

      const map = new Map();
      for (const ctx of contexts) {
        const keyVals = resolvedGroupBy.map((g) => evalExpr(g, ctx, params, null));
        const key = JSON.stringify(keyVals);
        if (!map.has(key)) {
          map.set(key, { rep: ctx, rows: [] });
        }
        map.get(key).rows.push(ctx);
      }
      grouped = Array.from(map.values());
    }

    if (stmt.having) {
      grouped = grouped.filter((g) => Boolean(evalExpr(stmt.having, g.rep, params, g.rows)));
    }
  } else {
    grouped = contexts.map((ctx) => ({ rep: ctx, rows: null }));
  }

  // Project rows (keep positional colValues & context alongside for ORDER BY)
  let projected = grouped.map((g) => {
    const out = {};
    const colValues = [];
    for (const colItem of stmt.columns) {
      if (colItem.expr.kind === 'star') {
        if (colItem.expr.table) {
          const k = Object.keys(g.rep.sources).find(
            (s) => s.toLowerCase() === colItem.expr.table.toLowerCase()
          );
          if (k && g.rep.sources[k]) {
            const cloned = deepClone(g.rep.sources[k]);
            Object.assign(out, cloned);
            for (const v of Object.values(cloned)) colValues.push(v);
          }
        } else {
          for (const srcKey of g.rep.order) {
            if (g.rep.sources[srcKey]) {
              const cloned = deepClone(g.rep.sources[srcKey]);
              Object.assign(out, cloned);
              for (const v of Object.values(cloned)) colValues.push(v);
            }
          }
        }
      } else {
        const key = colItem.alias || deriveColumnName(colItem.expr);
        const val = deepClone(evalExpr(colItem.expr, g.rep, params, g.rows));
        out[key] = val;
        colValues.push(val);
      }
    }
    return { row: out, colValues, rep: g.rep, rows: g.rows };
  });

  // DISTINCT
  if (stmt.distinct) {
    const seen = new Set();
    projected = projected.filter((item) => {
      const key = JSON.stringify(item.row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // ORDER BY
  if (stmt.orderBy.length > 0) {
    projected.sort((a, b) => {
      for (const ob of stmt.orderBy) {
        const evalSort = (entry) => {
          // Positional ORDER BY k (1-indexed into projected columns)
          if (
            ob.expr.kind === 'literal' &&
            typeof ob.expr.value === 'number' &&
            Number.isInteger(ob.expr.value) &&
            ob.expr.value >= 1 &&
            ob.expr.value <= entry.colValues.length
          ) {
            return entry.colValues[ob.expr.value - 1];
          }
          // Ordering by a projected alias name directly
          if (ob.expr.kind === 'col' && !ob.expr.table && Object.prototype.hasOwnProperty.call(entry.row, ob.expr.col)) {
            return entry.row[ob.expr.col];
          }
          return evalExpr(ob.expr, entry.rep, params, entry.rows);
        };

        const va = evalSort(a);
        const vb = evalSort(b);
        const aNull = va === null || va === undefined;
        const bNull = vb === null || vb === undefined;

        if (aNull && bNull) continue;
        if (aNull || bNull) {
          const nullsFirst = ob.nulls ? ob.nulls === 'FIRST' : ob.dir === 'DESC';
          if (aNull) return nullsFirst ? -1 : 1;
          return nullsFirst ? 1 : -1;
        }

        const cmp = compareValues(va, vb);
        if (cmp !== 0) {
          return ob.dir === 'DESC' ? -cmp : cmp;
        }
      }
      return 0;
    });
  }

  let finalRows = projected.map((p) => p.row);

  // OFFSET / LIMIT
  if (stmt.offset) {
    const off = Number(evalExpr(stmt.offset, { sources: {}, order: [], outerCtx }, params, null)) || 0;
    finalRows = finalRows.slice(Math.max(0, off));
  }
  if (stmt.limit) {
    const lim = Number(evalExpr(stmt.limit, { sources: {}, order: [], outerCtx }, params, null));
    if (Number.isFinite(lim) && lim >= 0) {
      finalRows = finalRows.slice(0, lim);
    }
  }

  return { rows: finalRows, rowCount: finalRows.length, command: 'SELECT' };
}

// ============================================================================
// Top-level Query Dispatch & Transactions
// ============================================================================
function executeRawQuery(text, params = [], txContext = null) {
  if (text && typeof text === 'object' && typeof text.text === 'string') {
    params = Array.isArray(text.values) ? text.values : params;
    text = text.text;
  }
  if (typeof text !== 'string') {
    throw new Error('SQL query must be a string');
  }
  const trimmed = text
    .trim()
    .replace(/^(?:\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/))+/, '')
    .trim()
    .replace(/;+\s*$/, '')
    .trim();
  if (!trimmed) {
    return { rows: [], rowCount: 0, command: '' };
  }

  const upper = trimmed.toUpperCase();

  // Transaction control
  if (/^(BEGIN|START\s+TRANSACTION)\b/.test(upper)) {
    if (txContext) {
      txContext.inTx = true;
      txContext.snapshot = deepClone(state);
    }
    return { rows: [], rowCount: 0, command: 'BEGIN' };
  }
  if (/^(COMMIT|END)\b/.test(upper)) {
    if (txContext) {
      txContext.inTx = false;
      txContext.snapshot = null;
    }
    return { rows: [], rowCount: 0, command: 'COMMIT' };
  }
  if (/^ROLLBACK\b/.test(upper)) {
    if (txContext && txContext.snapshot) {
      state = txContext.snapshot;
      txContext.inTx = false;
      txContext.snapshot = null;
    }
    return { rows: [], rowCount: 0, command: 'ROLLBACK' };
  }

  // DDL & session no-ops
  if (/^(?:CREATE|ALTER|DROP|SET|SAVEPOINT|RELEASE\s+SAVEPOINT)\b|^DO\s+\$/i.test(upper)) {
    // Support ALTER TABLE tbl ADD COLUMN [IF NOT EXISTS] col ...
    const alterMatch = trimmed.match(/ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i);
    if (alterMatch) {
      const tbl = alterMatch[1].toLowerCase();
      const col = alterMatch[2];
      if (SCHEMAS[tbl] && !SCHEMAS[tbl].columns.includes(col)) {
        SCHEMAS[tbl].columns.push(col);
      }
    }
    return { rows: [], rowCount: 0, command: 'DDL' };
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) {
    return { rows: [], rowCount: 0, command: '' };
  }

  const parser = new Parser(tokens);
  const first = parser.peek();

  let stmt = null;
  if (first.type === 'word') {
    switch (first.upper) {
      case 'SELECT':
        stmt = parser.parseSelect();
        break;
      case 'WITH':
        stmt = parser.parseWith();
        break;
      case 'INSERT':
        stmt = parser.parseInsert();
        break;
      case 'UPDATE':
        stmt = parser.parseUpdate();
        break;
      case 'DELETE':
        stmt = parser.parseDelete();
        break;
      default:
        break;
    }
  }

  if (!stmt) {
    throw new Error(`Unsupported SQL statement: ${trimmed.slice(0, 120)}`);
  }

  if (!parser.eof()) {
    const trailing = parser.tokens
      .slice(parser.pos, parser.pos + 5)
      .map((t) => t.value)
      .join(' ');
    throw new Error(`Unexpected trailing SQL token(s) "${trailing}" in: ${trimmed.slice(0, 160)}`);
  }

  switch (stmt.kind) {
    case 'select':
      return executeSelect(stmt, params, null);
    case 'with':
      return executeWith(stmt, params, null);
    case 'insert':
      return executeInsert(stmt, params);
    case 'update':
      return executeUpdate(stmt, params);
    case 'delete':
      return executeDelete(stmt, params);
    default:
      throw new Error(`Unsupported SQL statement: ${trimmed.slice(0, 120)}`);
  }
}

async function query(text, params = []) {
  return executeRawQuery(text, params, null);
}

async function connect() {
  const txContext = { inTx: false, snapshot: null };
  return {
    query: async (text, params = []) => executeRawQuery(text, params, txContext),
    release: () => {
      if (txContext.inTx && txContext.snapshot) {
        state = txContext.snapshot;
        txContext.inTx = false;
        txContext.snapshot = null;
      }
    },
  };
}

const pool = {
  query,
  connect,
  end: async () => {},
};

function __reset() {
  state = createEmptyState();
  cteStack.length = 0;
}

async function __seedLaunchServices() {
  for (const svc of LAUNCH_SERVICES) {
    await query(
      `INSERT INTO services (name, description, category, estimated_duration)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (name) DO NOTHING`,
      [svc.name, svc.description, svc.category, svc.estimated_duration]
    );
  }
  return deepClone(state.services);
}

function __getState() {
  return deepClone(state);
}

module.exports = {
  query,
  connect,
  pool,
  LAUNCH_SERVICES,
  __reset,
  __seedLaunchServices,
  __getState,
};
