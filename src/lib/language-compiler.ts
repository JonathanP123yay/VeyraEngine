import type { GameBlock, GameSourceLanguage } from '../types'

export type LanguageCompileResult = {
  typescript: string
  javascript: string
}

type Token = { value: string; line: number }
type Parameter = { type: string; name: string }

const apiType = `interface GameAPI {
  readonly width: number;
  readonly height: number;
  clear(color: string): void;
  rect(x: number, y: number, width: number, height: number, color: string): void;
  circle(x: number, y: number, radius: number, color: string): void;
  text(value: string, x: number, y: number, color: string, size?: number): void;
  keyDown(key: string): boolean;
  log(...values: unknown[]): void;
}`

const allowedGameMethods = new Set(['clear', 'rect', 'circle', 'text', 'keyDown', 'log', 'width', 'height'])
const allowedMathMethods = new Set(['abs', 'ceil', 'floor', 'max', 'min', 'random', 'round', 'sin', 'cos', 'sqrt', 'tan'])
const numericTypes = new Set(['int', 'long', 'short', 'byte', 'float', 'double', 'number'])
const stringTypes = new Set(['string', 'String', 'char'])
const qualifiers = new Set(['public', 'private', 'protected', 'static', 'inline', 'extern', 'virtual', 'final'])

function fail(message: string): never {
  throw new Error(message)
}

function normalizeExpression(expression: string, language: GameSourceLanguage): string {
  let result = expression.trim()
  if (language === 'Python') {
    result = result
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .replace(/\bNone\b/g, 'null')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||')
      .replace(/\bnot\b/g, '!')
      .replace(/\bmath\s*\.\s*/g, 'Math.')
      .replace(/\bprint\s*\(/g, 'game.log(')
      .replace(/\babs\s*\(/g, 'Math.abs(')
      .replace(/\bmin\s*\(/g, 'Math.min(')
      .replace(/\bmax\s*\(/g, 'Math.max(')
      .replace(/\brandom\s*\(/g, 'Math.random(')
  }
  result = result
    .replace(/\bgame\s*\.\s*key_down\b/g, 'game.keyDown')
    .replace(/\bgame\s*\.\s*(?:draw_rect|drawRect)\b/g, 'game.rect')
    .replace(/\bgame\s*\.\s*(?:draw_circle|drawCircle)\b/g, 'game.circle')
    .replace(/\bgame\s*\.\s*(?:draw_text|drawText)\b/g, 'game.text')
    .replace(/\bMathF?\s*\.\s*(Abs|Ceiling|Floor|Max|Min|Round|Sin|Cos|Sqrt|Tan)\b/g, (_, name: string) => `Math.${name.toLowerCase()}`)
    .replace(/\bstd\s*::\s*(abs|max|min|sin|cos|sqrt|tan)\b/g, 'Math.$1')

  const withoutStrings = result.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '')
  if (/[^A-Za-z0-9_$\s.+\-*/%<>=!&|(),]/.test(withoutStrings)) {
    fail('Only simple values, arithmetic, comparisons, logic, and approved API calls are supported.')
  }
  const forbidden = /\b(?:window|document|globalThis|fetch|XMLHttpRequest|WebSocket|eval|Function|require|process|import|export|this|new)\b/
  if (forbidden.test(withoutStrings)) fail('Only the Veyra Game API and approved Math functions are available.')

  const memberPattern = /\b([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)/g
  let member: RegExpExecArray | null
  while ((member = memberPattern.exec(withoutStrings))) {
    const root = member[1]
    const property = member[2]
    if (root === 'game' && allowedGameMethods.has(property)) continue
    if (root === 'Math' && (allowedMathMethods.has(property) || property === 'PI' || property === 'E')) continue
    fail(`"${root}.${property}" is not available in the Veyra Game API.`)
  }

  const callPattern = /\b([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/g
  let call: RegExpExecArray | null
  while ((call = callPattern.exec(withoutStrings))) {
    const name = call[1].replace(/\s/g, '')
    if (name.startsWith('game.')) {
      if (!allowedGameMethods.has(name.slice(5)) || ['width', 'height'].includes(name.slice(5))) {
        fail(`Function "${name}" is not allowed. Use the documented Veyra Game API methods.`)
      }
      continue
    }
    if (name.startsWith('Math.')) {
      if (!allowedMathMethods.has(name.slice(5))) fail(`Math function "${name}" is not allowed.`)
      continue
    }
    fail(`Function "${name}" is not allowed. Use the documented Veyra Game API methods.`)
  }

  if (/\[[^\]]+\]/.test(withoutStrings)) fail('Array and computed-property access are not supported by this translator.')
  return result
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let index = 0
  let line = 1
  const operators = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=']

  while (index < source.length) {
    const char = source[index]
    if (char === '\n') {
      line += 1
      index += 1
      continue
    }
    if (/\s/.test(char)) {
      index += 1
      continue
    }
    if (source.startsWith('//', index)) {
      const newline = source.indexOf('\n', index)
      index = newline < 0 ? source.length : newline
      continue
    }
    if (source.startsWith('/*', index)) {
      const close = source.indexOf('*/', index + 2)
      if (close < 0) fail(`Unclosed comment on line ${line}.`)
      line += (source.slice(index, close + 2).match(/\n/g) ?? []).length
      index = close + 2
      continue
    }
    if (char === '"' || char === "'") {
      const quote = char
      const start = index
      const startLine = line
      index += 1
      let closed = false
      while (index < source.length) {
        if (source[index] === '\\') {
          index += 2
          continue
        }
        if (source[index] === quote) {
          index += 1
          closed = true
          break
        }
        if (source[index] === '\n') line += 1
        index += 1
      }
      if (!closed) fail(`Unclosed string on line ${startLine}.`)
      tokens.push({ value: source.slice(start, index), line: startLine })
      continue
    }
    const number = source.slice(index).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/)
    if (number) {
      tokens.push({ value: number[0], line })
      index += number[0].length
      continue
    }
    const identifier = source.slice(index).match(/^[A-Za-z_$][\w$]*/)
    if (identifier) {
      tokens.push({ value: identifier[0], line })
      index += identifier[0].length
      continue
    }
    const operator = operators.find((candidate) => source.startsWith(candidate, index))
    if (operator) {
      tokens.push({ value: operator, line })
      index += operator.length
      continue
    }
    if ('{}()[].,;:+-*/%<>=!&|?:'.includes(char)) {
      tokens.push({ value: char, line })
      index += 1
      continue
    }
    fail(`Unsupported character "${char}" on line ${line}.`)
  }
  return tokens
}

function mapType(type: string): string {
  if (numericTypes.has(type)) return 'number'
  if (type === 'bool' || type === 'boolean') return 'boolean'
  if (stringTypes.has(type)) return 'string'
  if (type === 'GameAPI' || type === 'VeyraGame') return 'GameAPI'
  if (type === 'void') return 'void'
  fail(`Type "${type}" is not supported. Use number, bool, string, or GameAPI.`)
}

function normalizeFunctionName(name: string): string {
  const lower = name.toLowerCase()
  if (lower === 'setup' || lower === 'start') return 'setup'
  if (lower === 'update') return 'update'
  if (lower === 'draw') return 'draw'
  fail(`Only setup, update, and draw functions are allowed (received "${name}").`)
}

function validateFunction(name: string, parameters: Parameter[]): string {
  if (!parameters.length || parameters[0].type !== 'GameAPI' || parameters[0].name !== 'game') {
    fail(`${name} must take "GameAPI game" as its first parameter.`)
  }
  if (parameters.length > (name === 'update' ? 2 : 1)) {
    fail(`${name} has too many parameters.`)
  }
  if (name === 'update' && parameters[1] && mapType(parameters[1].type) !== 'number') {
    fail('The second update parameter must be a number (delta time).')
  }
  return parameters.map((parameter, index) => {
    const type = index === 0 ? 'GameAPI' : 'number'
    return `${parameter.name}: ${type}`
  }).join(', ')
}

class CLikeParser {
  private readonly tokens: Token[]
  private index = 0

  constructor(source: string) {
    this.tokens = tokenize(source)
  }

  parse(): string {
    const functions: string[] = []
    const names = new Set<string>()
    while (!this.done()) {
      while (qualifiers.has(this.peek())) this.take()
      const returnType = this.take()
      if (mapType(returnType) !== 'void') fail('Game functions must return void.')
      const rawName = this.takeIdentifier()
      const name = normalizeFunctionName(rawName)
      if (names.has(name)) fail(`The ${name} function is declared more than once.`)
      names.add(name)
      this.expect('(')
      const parameters = this.parseParameters()
      this.expect(')')
      const parameterText = validateFunction(name, parameters)
      this.expect('{')
      const body = this.parseStatements()
      functions.push(`function ${name}(${parameterText}): void {\n${body}\n}`)
    }
    if (!functions.some((fn) => fn.startsWith('function update(') || fn.startsWith('function draw('))) {
      fail('Add an update(GameAPI game, float deltaTime) or draw(GameAPI game) function.')
    }
    return functions.join('\n\n')
  }

  private parseParameters(): Parameter[] {
    const parameters: Parameter[] = []
    if (this.peek() === ')') return parameters
    do {
      if (this.peek() === 'const') this.take()
      const type = this.take()
      mapType(type)
      const name = this.takeIdentifier()
      if (this.peek() === '*' || this.peek() === '&' || this.peek() === '[') {
        fail('Pointer, reference, and array parameters are not supported.')
      }
      parameters.push({ type, name })
      if (this.peek() !== ',') break
      this.take()
    } while (true)
    return parameters
  }

  private parseStatements(): string {
    const statements: string[] = []
    while (!this.done() && this.peek() !== '}') {
      statements.push(this.parseStatement())
    }
    this.expect('}')
    return statements.filter(Boolean).map((statement) => `  ${statement.replace(/\n/g, '\n  ')}`).join('\n')
  }

  private parseStatement(): string {
    if (this.peek() === 'if') return this.parseIf()
    if (this.peek() === 'while') return this.parseWhile()
    if (this.peek() === 'for') return this.parseFor()
    if (this.peek() === 'return') {
      this.take()
      const expression = this.collectUntil(';')
      this.expect(';')
      return expression ? `return ${normalizeExpression(expression, 'C')};` : 'return;'
    }
    if (this.peek() === '{') {
      this.take()
      return `{\n${this.parseStatements()}\n}`
    }
    if (this.peek() === 'const' || this.isType(this.peek())) return this.parseDeclaration(true)

    const expression = this.collectUntil(';')
    this.expect(';')
    return this.renderStatement(expression)
  }

  private parseIf(): string {
    this.expect('if')
    const condition = normalizeExpression(this.collectParenthesized(), 'C')
    this.expect('{')
    const body = this.parseStatements()
    let result = `if (${condition}) {\n${body}\n}`
    if (this.peek() === 'else') {
      this.take()
      if (this.peek() === 'if') {
        result += ` else ${this.parseIf()}`
      } else {
        this.expect('{')
        result += ` else {\n${this.parseStatements()}\n}`
      }
    }
    return result
  }

  private parseWhile(): string {
    this.expect('while')
    const condition = normalizeExpression(this.collectParenthesized(), 'C')
    this.expect('{')
    const body = this.parseStatements()
    return `while (${condition}) {\n${body}\n}`
  }

  private parseFor(): string {
    this.expect('for')
    this.expect('(')
    const init = this.collectUntil(';')
    this.expect(';')
    const condition = normalizeExpression(this.collectUntil(';'), 'C')
    this.expect(';')
    const increment = normalizeExpression(this.collectUntil(')'), 'C')
    this.expect(')')
    this.expect('{')
    const body = this.parseStatements()
    return `for (${this.renderForInitializer(init)}; ${condition}; ${increment}) {\n${body}\n}`
  }

  private renderForInitializer(source: string): string {
    const declaration = source.trim().match(/^(const\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*=\s*(.+)$/)
    if (declaration) {
      const [, constant, type, name, value] = declaration
      return `${constant ? 'const' : 'let'} ${name}: ${mapType(type)} = ${normalizeExpression(value, 'C')}`
    }
    return this.renderStatement(source).replace(/;$/, '')
  }

  private parseDeclaration(withSemicolon: boolean): string {
    const constant = this.peek() === 'const'
    if (constant) this.take()
    const type = this.take()
    mapType(type)
    const name = this.takeIdentifier()
    if (this.peek() === '[') fail('Array declarations are not supported.')
    let value = ''
    if (this.peek() === '=') {
      this.take()
      value = normalizeExpression(this.collectUntil(withSemicolon ? ';' : ')'), 'C')
    }
    if (withSemicolon) this.expect(';')
    return `${constant ? 'const' : 'let'} ${name}: ${mapType(type)}${value ? ` = ${value}` : ''}${withSemicolon ? ';' : ''}`
  }

  private renderStatement(source: string): string {
    const expression = source.trim()
    if (!expression) return ''
    const assignment = expression.match(/^([A-Za-z_$][\w$]*)\s*(=|\+=|-=|\*=|\/=|%=|\+\+|--)\s*(.*)$/)
    if (assignment) {
      const [, name, operator, value] = assignment
      return operator === '++' || operator === '--'
        ? `${name}${operator};`
        : `${name} ${operator} ${normalizeExpression(value, 'C')};`
    }
    return `${normalizeExpression(expression, 'C')};`
  }

  private collectParenthesized(): string {
    this.expect('(')
    let depth = 1
    const values: string[] = []
    while (!this.done() && depth > 0) {
      const value = this.take()
      if (value === '(') depth += 1
      if (value === ')') depth -= 1
      if (depth > 0) values.push(value)
    }
    if (depth !== 0) fail('Unclosed condition.')
    return values.join(' ')
  }

  private collectUntil(terminator: string): string {
    const values: string[] = []
    let depth = 0
    while (!this.done()) {
      const value = this.peek()
      if (value === terminator && depth === 0) break
      if (value === '(') depth += 1
      if (value === ')') depth -= 1
      if (depth < 0) fail(`Unexpected ")" on line ${this.tokens[this.index].line}.`)
      values.push(this.take())
    }
    if (depth !== 0) fail('Unclosed parentheses in expression.')
    return values.join(' ')
  }

  private isType(value: string): boolean {
    return numericTypes.has(value) || stringTypes.has(value) ||
      value === 'bool' || value === 'boolean' || value === 'GameAPI' || value === 'VeyraGame'
  }

  private takeIdentifier(): string {
    const token = this.take()
    if (!/^[A-Za-z_$][\w$]*$/.test(token)) fail(`Expected an identifier, found "${token}".`)
    return token
  }

  private expect(expected: string): void {
    const actual = this.take()
    if (actual !== expected) fail(`Expected "${expected}", found "${actual}".`)
  }

  private peek(): string {
    return this.tokens[this.index]?.value ?? ''
  }

  private take(): string {
    const token = this.tokens[this.index]
    if (!token) fail('Unexpected end of source.')
    this.index += 1
    return token.value
  }

  private done(): boolean {
    return this.index >= this.tokens.length
  }
}

type PythonLine = { indent: number; text: string; number: number }

class PythonParser {
  private readonly lines: PythonLine[]
  private index = 0

  constructor(source: string) {
    this.lines = source.split(/\r?\n/).flatMap((raw, index) => {
      if (raw.includes('\t')) fail(`Tabs are not supported for indentation (line ${index + 1}).`)
      const text = raw.trim()
      if (!text || text.startsWith('#')) return []
      const indent = raw.length - raw.trimStart().length
      return [{ indent, text, number: index + 1 }]
    })
  }

  parse(): string {
    const functions: string[] = []
    const names = new Set<string>()
    while (this.index < this.lines.length) {
      const line = this.lines[this.index]
      const definition = line.text.match(/^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:\s*$/)
      if (line.indent !== 0 || !definition) {
        fail(`Only top-level setup, update, and draw functions are supported (line ${line.number}).`)
      }
      this.index += 1
      const name = normalizeFunctionName(definition[1])
      if (names.has(name)) fail(`The ${name} function is declared more than once.`)
      names.add(name)
      const parameterNames = definition[2].split(',').map((item) => item.trim()).filter(Boolean)
      const parameters = parameterNames.map((parameter) => ({ type: 'number', name: parameter }))
      if (parameters.length) parameters[0].type = 'GameAPI'
      const parameterText = validateFunction(name, parameters)
      const body = this.parseNested(0)
      functions.push(`function ${name}(${parameterText}): void {\n${body}\n}`)
    }
    if (!functions.some((fn) => fn.startsWith('function update(') || fn.startsWith('function draw('))) {
      fail('Add an update(game, delta_time) or draw(game) function.')
    }
    return functions.join('\n\n')
  }

  private parseNested(parentIndent: number): string {
    const next = this.lines[this.index]
    if (!next || next.indent <= parentIndent) fail(`Expected an indented block after line ${this.lines[Math.max(0, this.index - 1)]?.number ?? 1}.`)
    return this.parseBlock(next.indent)
  }

  private parseBlock(indent: number): string {
    const statements: string[] = []
    while (this.index < this.lines.length) {
      const line = this.lines[this.index]
      if (line.indent < indent) break
      if (line.indent > indent) fail(`Unexpected indentation on line ${line.number}.`)
      if (/^(if|elif)\b/.test(line.text)) {
        statements.push(this.parseIf(indent))
        continue
      }
      const loop = line.text.match(/^while\s+(.+)\s*:\s*$/)
      if (loop) {
        this.index += 1
        const condition = normalizeExpression(loop[1], 'Python')
        const body = this.parseNested(indent)
        statements.push(`while (${condition}) {\n${body}\n}`)
        continue
      }
      if (/^(def|else|elif)\b/.test(line.text)) fail(`Unexpected "${line.text.split(/\s/)[0]}" on line ${line.number}.`)
      this.index += 1
      statements.push(this.parseSimple(line))
    }
    return statements.filter(Boolean).map((statement) => `  ${statement.replace(/\n/g, '\n  ')}`).join('\n')
  }

  private parseIf(indent: number): string {
    const line = this.lines[this.index]
    const match = line.text.match(/^(?:if|elif)\s+(.+)\s*:\s*$/)
    if (!match) fail(`Malformed if statement on line ${line.number}.`)
    this.index += 1
    const condition = normalizeExpression(match[1], 'Python')
    const body = this.parseNested(indent)
    let result = `if (${condition}) {\n${body}\n}`
    const next = this.lines[this.index]
    if (next?.indent === indent && /^elif\b/.test(next.text)) {
      result += ` else ${this.parseIf(indent)}`
    } else if (next?.indent === indent && /^else\s*:\s*$/.test(next.text)) {
      this.index += 1
      const elseBody = this.parseNested(indent)
      result += ` else {\n${elseBody}\n}`
    }
    return result
  }

  private parseSimple(line: PythonLine): string {
    if (line.text === 'pass') return ''
    const returnMatch = line.text.match(/^return(?:\s+(.+))?$/)
    if (returnMatch) {
      return returnMatch[1] ? `return ${normalizeExpression(returnMatch[1], 'Python')};` : 'return;'
    }
    const assignment = line.text.match(/^([A-Za-z_$][\w$]*)\s*(=|\+=|-=|\*=|\/=|%=)\s*(.+)$/)
    if (assignment) {
      const [, name, operator, expression] = assignment
      return operator === '='
        ? `var ${name} = ${normalizeExpression(expression, 'Python')};`
        : `${name} ${operator} ${normalizeExpression(expression, 'Python')};`
    }
    return `${normalizeExpression(line.text, 'Python')};`
  }
}

function preprocessCLike(source: string): string {
  return source.split(/\r?\n/).map((line, index) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('#include')) {
      if (!/^#include\s*[<"](?:stdio\.h|stdlib\.h|stdbool\.h|math\.h|iostream|string)[>"]\s*$/.test(trimmed)) {
        fail(`Only standard C/C++ includes are allowed (line ${index + 1}).`)
      }
      return ''
    }
    if (/^using\s+(?:System|System\.Math|namespace\s+std)\s*;\s*$/.test(trimmed)) return ''
    return line
  }).join('\n')
}

function createBlockSource(blocks: GameBlock[]): string {
  const statements = blocks.map((block, index) => {
    const number = (value: number, field: string) => {
      if (!Number.isFinite(value)) fail(`Block ${index + 1} has an invalid ${field}.`)
      return String(value)
    }
    const color = JSON.stringify(block.color)
    switch (block.kind) {
      case 'clear':
        return `game.clear(${color});`
      case 'rectangle':
        return `game.rect(${number(block.x, 'x')}, ${number(block.y, 'y')}, ${number(block.width, 'width')}, ${number(block.height, 'height')}, ${color});`
      case 'circle':
        return `game.circle(${number(block.x, 'x')}, ${number(block.y, 'y')}, ${number(block.radius, 'radius')}, ${color});`
      case 'text':
        return `game.text(${JSON.stringify(block.text)}, ${number(block.x, 'x')}, ${number(block.y, 'y')}, ${color});`
      case 'keyRectangle':
        if (!block.key) fail(`Block ${index + 1} needs a key to listen for.`)
        return `if (game.keyDown(${JSON.stringify(block.key)})) {\n  game.rect(${number(block.x, 'x')}, ${number(block.y, 'y')}, ${number(block.width, 'width')}, ${number(block.height, 'height')}, ${color});\n}`
      default:
        fail(`Block ${index + 1} uses an unsupported block type.`)
    }
  })
  return `function update(game: GameAPI, deltaTime: number): void {\n${statements.map((statement) => `  ${statement.replace(/\n/g, '\n  ')}`).join('\n')}\n}`
}

export async function compileGameSource(
  language: Exclude<GameSourceLanguage, 'JavaScript/HTML'>,
  source: string,
  blocks: GameBlock[] = [],
): Promise<LanguageCompileResult> {
  const body = language === 'Blocks'
    ? createBlockSource(blocks)
    : language === 'Python'
      ? new PythonParser(source).parse()
      : new CLikeParser(preprocessCLike(source)).parse()
  const typescript = `${apiType}\n\n${body}\n`
  const ts = await import('typescript')
  const result = ts.transpileModule(typescript, {
    compilerOptions: {
      module: ts.ModuleKind.None,
      target: ts.ScriptTarget.ES2020,
      strict: true,
    },
    reportDiagnostics: true,
  })
  const errors = (result.diagnostics ?? []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  if (errors.length) {
    const message = errors.map((diagnostic) =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
    ).join('\n')
    fail(`Could not generate valid TypeScript: ${message}`)
  }
  return { typescript, javascript: result.outputText }
}

export function starterSource(language: Exclude<GameSourceLanguage, 'JavaScript/HTML' | 'Blocks'>): string {
  switch (language) {
    case 'Python':
      return `def update(game, delta_time):
    game.clear("#10162a")
    if game.key_down("ArrowRight"):
        game.rect(120, 120, 40, 40, "#19d3f0")
    game.text("Press the right arrow", 24, 40, "#ffffff")
`
    case 'C':
      return `void update(GameAPI game, float deltaTime) {
  game.clear("#10162a");
  if (game.keyDown("ArrowRight")) {
    game.rect(120, 120, 40, 40, "#19d3f0");
  }
  game.text("Press the right arrow", 24, 40, "#ffffff");
}`
    case 'C#':
      return `public static void Update(GameAPI game, float deltaTime) {
  game.clear("#10162a");
  if (game.keyDown("ArrowRight")) {
    game.rect(120, 120, 40, 40, "#19d3f0");
  }
  game.text("Press the right arrow", 24, 40, "#ffffff");
}`
    case 'C++':
      return `void update(GameAPI game, float deltaTime) {
  game.clear("#10162a");
  if (game.keyDown("ArrowRight")) {
    game.rect(120, 120, 40, 40, "#19d3f0");
  }
  game.text("Press the right arrow", 24, 40, "#ffffff");
}`
  }
}
