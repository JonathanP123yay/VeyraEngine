import type { GameBlock, GameScriptFile, GameScriptLanguage, GameSourceLanguage } from '../types'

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
const stringTypes = new Set(['string', 'String', 'char', 'str'])
const qualifiers = new Set(['public', 'private', 'protected', 'static', 'inline', 'extern', 'virtual', 'final'])

function fail(message: string): never {
  throw new Error(message)
}

function normalizeExpression(expression: string, language: GameSourceLanguage, functions = new Set<string>()): string {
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
    if (functions.has(name)) continue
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
  private readonly allowedFunctions: Set<string>

  constructor(source: string, allowedFunctions = new Set<string>()) {
    this.tokens = tokenize(source)
    this.allowedFunctions = allowedFunctions
  }

  parse(): string {
    const functions: string[] = []
    const names = new Set<string>()
    while (!this.done()) {
      while (qualifiers.has(this.peek())) this.take()
      const returnType = this.take()
      const returnTypeName = mapType(returnType)
      const rawName = this.takeIdentifier()
      const isLifecycle = ['setup', 'start', 'update', 'draw'].includes(rawName.toLowerCase())
      if (isLifecycle && returnTypeName !== 'void') fail('Game lifecycle functions must return void.')
      const name = isLifecycle ? normalizeFunctionName(rawName) : rawName
      if (names.has(name)) fail(`The ${name} function is declared more than once.`)
      names.add(name)
      this.expect('(')
      const parameters = this.parseParameters()
      this.expect(')')
      const parameterText = isLifecycle
        ? validateFunction(name, parameters)
        : parameters.map((parameter) => `${parameter.name}: ${mapType(parameter.type)}`).join(', ')
      this.expect('{')
      const body = this.parseStatements()
      functions.push(`function ${name}(${parameterText}): ${returnTypeName} {\n${body}\n}`)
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
    const condition = normalizeExpression(this.collectParenthesized(), 'C', this.allowedFunctions)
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
    const condition = normalizeExpression(this.collectParenthesized(), 'C', this.allowedFunctions)
    this.expect('{')
    const body = this.parseStatements()
    return `while (${condition}) {\n${body}\n}`
  }

  private parseFor(): string {
    this.expect('for')
    this.expect('(')
    const init = this.collectUntil(';')
    this.expect(';')
    const condition = normalizeExpression(this.collectUntil(';'), 'C', this.allowedFunctions)
    this.expect(';')
    const increment = normalizeExpression(this.collectUntil(')'), 'C', this.allowedFunctions)
    this.expect(')')
    this.expect('{')
    const body = this.parseStatements()
    return `for (${this.renderForInitializer(init)}; ${condition}; ${increment}) {\n${body}\n}`
  }

  private renderForInitializer(source: string): string {
    const declaration = source.trim().match(/^(const\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*=\s*(.+)$/)
    if (declaration) {
      const [, constant, type, name, value] = declaration
      return `${constant ? 'const' : 'let'} ${name}: ${mapType(type)} = ${normalizeExpression(value, 'C', this.allowedFunctions)}`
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
      value = normalizeExpression(this.collectUntil(withSemicolon ? ';' : ')'), 'C', this.allowedFunctions)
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
        : `${name} ${operator} ${normalizeExpression(value, 'C', this.allowedFunctions)};`
    }
    return `${normalizeExpression(expression, 'C', this.allowedFunctions)};`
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
  private readonly allowedFunctions: Set<string>
  private readonly requireLifecycle: boolean

  constructor(source: string, allowedFunctions = new Set<string>(), requireLifecycle = true) {
    this.allowedFunctions = allowedFunctions
    this.requireLifecycle = requireLifecycle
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
      const rawName = definition[1]
      const isLifecycle = ['setup', 'start', 'update', 'draw'].includes(rawName.toLowerCase())
      if (isLifecycle && !this.requireLifecycle) {
        fail(`Lifecycle function "${rawName}" belongs in the entry module.`)
      }
      const name = isLifecycle ? normalizeFunctionName(rawName) : rawName
      if (names.has(name)) fail(`The ${name} function is declared more than once.`)
      names.add(name)
      const parameterSpecs = definition[2].split(',').map((item) => item.trim()).filter(Boolean)
      const parameters = parameterSpecs.map((parameter, parameterIndex) => {
        const match = parameter.match(/^([A-Za-z_$][\w$]*)(?:\s*:\s*([A-Za-z_$][\w$]*))?$/)
        if (!match) fail(`Unsupported parameter "${parameter}" in ${rawName}.`)
        const type = isLifecycle && parameterIndex === 0
          ? 'GameAPI'
          : match[2] ? mapType(match[2]) : 'number'
        return { name: match[1], type }
      })
      const parameterText = isLifecycle
        ? validateFunction(name, parameters)
        : parameters.map((parameter) => `${parameter.name}: ${parameter.type}`).join(', ')
      const body = this.parseNested(0)
      const returnType = isLifecycle ? 'void' : 'unknown'
      functions.push(`function ${name}(${parameterText}): ${returnType} {\n${body}\n}`)
    }
    if (this.requireLifecycle && !functions.some((fn) =>
      fn.startsWith('function update(') || fn.startsWith('function draw('))) {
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
        const condition = normalizeExpression(loop[1], 'Python', this.allowedFunctions)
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
    const condition = normalizeExpression(match[1], 'Python', this.allowedFunctions)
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
      return returnMatch[1] ? `return ${normalizeExpression(returnMatch[1], 'Python', this.allowedFunctions)};` : 'return;'
    }
    const assignment = line.text.match(/^([A-Za-z_$][\w$]*)\s*(=|\+=|-=|\*=|\/=|%=)\s*(.+)$/)
    if (assignment) {
      const [, name, operator, expression] = assignment
      return operator === '='
        ? `var ${name} = ${normalizeExpression(expression, 'Python', this.allowedFunctions)};`
        : `${name} ${operator} ${normalizeExpression(expression, 'Python', this.allowedFunctions)};`
    }
    return `${normalizeExpression(line.text, 'Python', this.allowedFunctions)};`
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

type ModuleImport = { specifier: string; names: { imported: string; local: string }[] }

function normalizeFilePath(path: string): string {
  const parts: string[] = []
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) fail(`Path "${path}" leaves the project directory.`)
      parts.pop()
    } else {
      parts.push(part)
    }
  }
  if (!parts.length) fail('Source file path cannot be empty.')
  return parts.join('/')
}

function resolveModuleFile(
  importer: GameScriptFile,
  specifier: string,
  files: GameScriptFile[],
  extensions: string[],
): GameScriptFile {
  if (!specifier.startsWith('.')) fail(`Module imports must use a relative path (received "${specifier}").`)
  const directory = normalizeFilePath(importer.path).split('/').slice(0, -1)
  const base = normalizeFilePath([...directory, specifier].join('/'))
  const candidates = extensions.some((extension) => base.endsWith(extension))
    ? [base]
    : extensions.map((extension) => `${base}${extension}`)
  const found = candidates.map((candidate) => files.find((file) => normalizeFilePath(file.path) === candidate))
    .find((file): file is GameScriptFile => file !== undefined)
  if (!found) fail(`Module "${specifier}" imported by "${importer.path}" was not found.`)
  return found
}

function transpileBundle(typescript: string): Promise<LanguageCompileResult> {
  return import('typescript').then((ts) => {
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
  })
}

function parseJavaScriptImports(source: string): { source: string; imports: ModuleImport[] } {
  const imports: ModuleImport[] = []
  const importLine = /^\s*import\s*\{\s*([^}]+)\s*\}\s*from\s*(['"])([^'"]+)\2\s*;?\s*$/gm
  const body = source.replace(importLine, (_line, names: string, _quote: string, specifier: string) => {
    imports.push({
      specifier,
      names: names.split(',').map((item) => {
        const [imported, local] = item.trim().split(/\s+as\s+/)
        if (!/^[A-Za-z_$][\w$]*$/.test(imported) || (local && !/^[A-Za-z_$][\w$]*$/.test(local))) {
          fail(`Unsupported named import "${item.trim()}".`)
        }
        return { imported, local: local ?? imported }
      }),
    })
    return ''
  })
  if (/^\s*import\b/m.test(body)) fail('Use named imports such as `import { helper } from "./helper.js";`.')
  return { source: body, imports }
}

function parseJavaScriptExports(source: string): { source: string; names: string[] } {
  if (/^\s*export\s+default\b/m.test(source)) fail('Default exports are not supported; use named exports.')
  const names = new Set<string>()
  for (const match of source.matchAll(/^\s*export\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
    names.add(match[1])
  }
  const body = source.replace(/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, '')
  const exportList = /^\s*export\s*\{\s*([^}]+)\s*\}\s*;?\s*$/gm
  const cleaned = body.replace(exportList, (_line, values: string) => {
    for (const item of values.split(',')) {
      const name = item.trim()
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) fail(`Unsupported export "${name}".`)
      names.add(name)
    }
    return ''
  })
  if (/^\s*export\b/m.test(cleaned)) fail('Only named function, class, and variable exports are supported.')
  return { source: cleaned, names: [...names] }
}

async function compileJavaScriptModules(files: GameScriptFile[], entry: GameScriptFile): Promise<LanguageCompileResult> {
  const byPath = new Map<string, GameScriptFile>()
  for (const file of files) {
    const path = normalizeFilePath(file.path)
    if (byPath.has(path)) fail(`More than one source file uses the path "${path}".`)
    byPath.set(path, file)
  }
  const compiled = new Map<string, { name: string; code: string; exports: string[] }>()
  const visiting = new Set<string>()
  let nextName = 0

  const compileModule = (file: GameScriptFile): string => {
    const path = normalizeFilePath(file.path)
    const cached = compiled.get(path)
    if (cached) return cached.name
    if (visiting.has(path)) fail(`Circular module dependency detected at "${path}".`)
    visiting.add(path)
    const parsedImports = parseJavaScriptImports(file.content)
    const imports: string[] = []
    for (const entryImport of parsedImports.imports) {
      const dependency = resolveModuleFile(file, entryImport.specifier, files, ['.js', '.mjs'])
      const dependencyName = compileModule(dependency)
      const dependencyExports = compiled.get(normalizeFilePath(dependency.path))?.exports ?? []
      for (const binding of entryImport.names) {
        if (!dependencyExports.includes(binding.imported)) {
          fail(`Module "${dependency.path}" does not export "${binding.imported}".`)
        }
        imports.push(`const ${binding.local} = ${dependencyName}[${JSON.stringify(binding.imported)}];`)
      }
    }
    const parsedExports = parseJavaScriptExports(parsedImports.source)
    const name = `__veyraModule${nextName++}`
    const moduleCode = `const ${name} = (() => {\n${imports.join('\n')}\n${parsedExports.source}\nreturn { ${parsedExports.names.map((item) => `${JSON.stringify(item)}: ${item}`).join(', ')} };\n})();`
    compiled.set(path, { name, code: moduleCode, exports: parsedExports.names })
    visiting.delete(path)
    return name
  }

  const entryName = compileModule(entry)
  const entryExports = compiled.get(normalizeFilePath(entry.path))?.exports ?? []
  const lifecycleNames = ['setup', 'update', 'draw']
  const declarations = lifecycleNames
    .filter((name) => entryExports.includes(name))
    .map((name) => `const ${name} = ${entryName}[${JSON.stringify(name)}];`)
  if (!entryExports.includes('update') && !entryExports.includes('draw')) {
    fail('The entry module must export an update or draw function.')
  }
  const moduleCode = [...compiled.values()].map((item) => item.code).join('\n')
  return transpileBundle(`${apiType}\n\n${moduleCode}\n${declarations.join('\n')}`)
}

function parsePythonImports(source: string): { source: string; imports: ModuleImport[] } {
  const imports: ModuleImport[] = []
  const importLine = /^\s*from\s+([.\w]+)\s+import\s+([\w,\s]+)\s*$/gm
  const body = source.replace(importLine, (_line, specifier: string, names: string) => {
    imports.push({
      specifier,
      names: names.split(',').map((item) => {
        const name = item.trim()
        if (!/^[A-Za-z_$][\w$]*$/.test(name)) fail(`Unsupported Python import "${name}".`)
        return { imported: name, local: name }
      }),
    })
    return ''
  })
  if (/^\s*(?:from|import)\b/m.test(body)) fail('Use named imports such as `from .helpers import clamp`.')
  return { source: body, imports }
}

async function compilePythonModules(files: GameScriptFile[], entry: GameScriptFile): Promise<LanguageCompileResult> {
  const byPath = new Map<string, GameScriptFile>()
  for (const file of files) {
    const path = normalizeFilePath(file.path)
    if (byPath.has(path)) fail(`More than one source file uses the path "${path}".`)
    byPath.set(path, file)
  }
  const parsed = new Map<string, { source: string; imports: ModuleImport[]; names: Set<string> }>()
  for (const file of files) {
    const path = normalizeFilePath(file.path)
    const module = parsePythonImports(file.content)
    const names = new Set([...module.source.matchAll(/^\s*def\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((match) => match[1]))
    parsed.set(path, { ...module, names })
  }
  const order: GameScriptFile[] = []
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (file: GameScriptFile) => {
    const path = normalizeFilePath(file.path)
    if (visiting.has(path)) fail(`Circular module dependency detected at "${path}".`)
    if (visited.has(path)) return
    visiting.add(path)
    const module = parsed.get(path)
    if (!module) fail(`Module "${path}" was not found.`)
    for (const imported of module.imports) {
      const moduleName = imported.specifier.replace(/^\.+/, '').replace(/\./g, '/')
      const candidate = imported.specifier.startsWith('.')
        ? resolveModuleFile(file, `./${moduleName}`, files, ['.py'])
        : resolveModuleFile(file, `./${moduleName}`, files, ['.py'])
      const dependency = parsed.get(normalizeFilePath(candidate.path))
      if (!dependency) fail(`Module "${candidate.path}" was not found.`)
      for (const binding of imported.names) {
        if (!dependency.names.has(binding.imported)) {
          fail(`Module "${candidate.path}" does not define "${binding.imported}".`)
        }
      }
      visit(candidate)
    }
    visiting.delete(path)
    visited.add(path)
    order.push(file)
  }
  visit(entry)

  const allNames = order.flatMap((file) => [...(parsed.get(normalizeFilePath(file.path))?.names ?? [])])
  if (new Set(allNames).size !== allNames.length) fail('Python module function names must be unique across the project.')
  const output: string[] = []
  for (const file of order) {
    const module = parsed.get(normalizeFilePath(file.path))
    if (!module) continue
    const importedNames = module.imports.flatMap((item) => item.names.map((name) => name.local))
    const localNames = [...module.names]
    const isEntry = normalizeFilePath(file.path) === normalizeFilePath(entry.path)
    output.push(new PythonParser(module.source, new Set([...importedNames, ...localNames]), isEntry).parse())
  }
  return transpileBundle(`${apiType}\n\n${output.join('\n\n')}`)
}

export async function compileScriptFiles(
  language: GameScriptLanguage,
  files: GameScriptFile[],
  entryFileId: string | null,
): Promise<LanguageCompileResult> {
  if (!files.length) fail('Create a script file before compiling this project.')
  const entry = files.find((file) => file.id === entryFileId) ?? files[0]
  if (language === 'JavaScript') return compileJavaScriptModules(files, entry)
  if (language === 'Python') return compilePythonModules(files, entry)
  const merged = files.map((file) => file.content).join('\n')
  const functionNames = new Set([...merged.matchAll(/\b(?:void|int|long|short|byte|float|double|number|bool|boolean|string|String|char)\s+([A-Za-z_$][\w$]*)\s*\(/g)]
    .map((match) => match[1]))
  return compileGameSource(language, merged, [], functionNames)
}

export async function compileGameSource(
  language: Exclude<GameSourceLanguage, 'JavaScript/HTML' | 'JavaScript'>,
  source: string,
  blocks: GameBlock[] = [],
  functions = new Set<string>(),
): Promise<LanguageCompileResult> {
  const body = language === 'Blocks'
    ? createBlockSource(blocks)
    : language === 'Python'
      ? new PythonParser(source).parse()
      : new CLikeParser(preprocessCLike(source), functions).parse()
  const typescript = `${apiType}\n\n${body}\n`
  return transpileBundle(typescript)
}

export function starterSource(language: Exclude<GameSourceLanguage, 'JavaScript/HTML' | 'JavaScript' | 'Blocks'>): string {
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
