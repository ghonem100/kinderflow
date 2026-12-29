/**
 * No arithmetic on money outside the money library (KF-S6-BILL-001 AC3).
 *
 * `total_minor / 2` is a float waiting to happen, and `a_minor + b_minor` forgets the
 * currency. Money goes through `Money` in `@kf/shared`, which can do neither.
 *
 * Comparing is allowed: `balance_minor > 0` loses nothing.
 */
const NAME = /(^|_)minor$|Minor$/;
const ARITHMETIC = new Set(['+', '-', '*', '/', '%', '**']);
const CONVERSION = new Set(['Number', 'parseFloat', 'parseInt', 'BigInt']);

/** The name that an expression reads, through `!`, `as`, `?.` and brackets. */
function nameOf(node) {
  switch (node?.type) {
    case 'Identifier':
      return node.name;
    case 'MemberExpression':
      return node.computed ? literal(node.property) : nameOf(node.property);
    case 'TSNonNullExpression':
    case 'TSAsExpression':
    case 'TSTypeAssertion':
    case 'TSSatisfiesExpression':
    case 'ChainExpression':
      return nameOf(node.expression);
    // `(paid_minor ?? 0) + 1`
    case 'LogicalExpression':
      return isMinor(node.left) ? nameOf(node.left) : nameOf(node.right);
    default:
      return undefined;
  }
}
const literal = (node) => (node.type === 'Literal' ? String(node.value) : undefined);
const isMinor = (node) => NAME.test(nameOf(node) ?? '');

const noMinorArithmetic = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      arithmetic:
        '"{{name}}" is money: use Money from @kf/shared, not arithmetic on a number (KF-S6-BILL-001).',
    },
  },
  create(context) {
    const report = (node, operand) =>
      context.report({ node, messageId: 'arithmetic', data: { name: nameOf(operand) } });
    const check = (node, ...operands) => {
      const found = operands.find(isMinor);
      if (found) report(node, found);
    };
    return {
      BinaryExpression(node) {
        if (ARITHMETIC.has(node.operator)) check(node, node.left, node.right);
      },
      AssignmentExpression(node) {
        if (ARITHMETIC.has(node.operator.slice(0, -1))) check(node, node.left, node.right);
      },
      UpdateExpression(node) {
        check(node, node.argument);
      },
      UnaryExpression(node) {
        if (node.operator === '-' || node.operator === '+') check(node, node.argument);
      },
      CallExpression(node) {
        const { callee } = node;
        const isMath = callee.type === 'MemberExpression' && nameOf(callee.object) === 'Math';
        if (isMath || (callee.type === 'Identifier' && CONVERSION.has(callee.name)))
          check(node, ...node.arguments);
      },
    };
  },
};

export const moneyPlugin = { rules: { 'no-minor-arithmetic': noMinorArithmetic } };

/** The library and its tests, and the formatter, which splits the digits of an integer. */
export const MONEY_LIBRARY = [
  'packages/shared/src/money.ts',
  'packages/shared/test/money.test.mjs',
  'packages/i18n/src/format.ts',
];

export const money = [
  {
    name: 'kf/money',
    plugins: { kf: moneyPlugin },
    rules: { 'kf/no-minor-arithmetic': 'error' },
  },
  {
    name: 'kf/money-library',
    files: MONEY_LIBRARY,
    rules: { 'kf/no-minor-arithmetic': 'off' },
  },
];
