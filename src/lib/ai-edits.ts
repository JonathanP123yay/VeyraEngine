import type { SceneObject } from '../types'

export type AiEdit =
  | { action: 'set_game_title'; value: string }
  | { action: 'set_duration'; value: number }
  | { action: 'set_goal'; value: number }
  | { action: 'add_sprite'; name: string; role: NonNullable<SceneObject['role']>; position: [number, number, number]; color: string }
  | { action: 'move_object'; target: string; position: [number, number, number] }
  | { action: 'rename_object'; target: string; value: string }
  | { action: 'set_color'; target: string; value: string }
  | { action: 'set_role'; target: string; value: NonNullable<SceneObject['role']> }
  | { action: 'set_visibility'; target: string; value: boolean }
  | { action: 'rotate_object'; target: string; rotation: [number, number, number] }
  | { action: 'scale_object'; target: string; scale: [number, number, number] }
  | { action: 'delete_object'; target: string }
  | { action: 'set_player_script'; value: string }

export type AiProposal = {
  reply: string
  changes: AiEdit[]
}

export type AiGameSnapshot = {
  title: string
  duration: number
  goalCount: number
  objects: SceneObject[]
  script: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredText(value: unknown, field: string, maxLength = 100): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maxLength) {
    throw new Error(`${field} must be a non-empty string of at most ${maxLength} characters`)
  }
  return value.trim()
}

function parsePosition(value: unknown): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3 ||
    value.some((coordinate) => typeof coordinate !== 'number' || !Number.isFinite(coordinate) || Math.abs(coordinate) > 20)) {
    throw new Error('position must be three finite numbers between -20 and 20')
  }
  return [value[0], value[1], value[2]]
}

function parseVector(value: unknown, min: number, max: number, field: string): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3 ||
    value.some((coordinate) => typeof coordinate !== 'number' || !Number.isFinite(coordinate) || coordinate < min || coordinate > max)) {
    throw new Error(`${field} must be three finite numbers between ${min} and ${max}`)
  }
  return [value[0], value[1], value[2]]
}

function parseColor(value: unknown) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error('color must be a six-digit hex value such as #19d3f0')
  }
  return value
}

function parseRole(value: unknown): NonNullable<SceneObject['role']> {
  if (value !== 'player' && value !== 'collectible' && value !== 'decor') {
    throw new Error('role must be player, collectible, or decor')
  }
  return value
}

function parseEdit(value: unknown): AiEdit {
  if (!isRecord(value) || typeof value.action !== 'string') {
    throw new Error('each change must have an action')
  }

  switch (value.action) {
    case 'set_game_title':
      return { action: value.action, value: requiredText(value.value, 'title', 80) }
    case 'set_duration':
      if (typeof value.value !== 'number' || !Number.isInteger(value.value) || value.value < 5 || value.value > 600) {
        throw new Error('duration must be a whole number between 5 and 600 seconds')
      }
      return { action: value.action, value: value.value }
    case 'set_goal':
      if (typeof value.value !== 'number' || !Number.isInteger(value.value) || value.value < 1 || value.value > 100) {
        throw new Error('goal must be a whole number between 1 and 100')
      }
      return { action: value.action, value: value.value }
    case 'add_sprite':
      return {
        action: value.action,
        name: requiredText(value.name, 'sprite name', 60),
        role: parseRole(value.role),
        position: parsePosition(value.position),
        color: parseColor(value.color),
      }
    case 'move_object':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        position: parsePosition(value.position),
      }
    case 'rename_object':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        value: requiredText(value.value, 'object name', 60),
      }
    case 'set_color':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        value: parseColor(value.value),
      }
    case 'set_role':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        value: parseRole(value.value),
      }
    case 'set_visibility':
      if (typeof value.value !== 'boolean') throw new Error('visibility must be true or false')
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        value: value.value,
      }
    case 'rotate_object':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        rotation: parseVector(value.rotation, -3600, 3600, 'rotation'),
      }
    case 'scale_object':
      return {
        action: value.action,
        target: requiredText(value.target, 'object target', 100),
        scale: parseVector(value.scale, 0.1, 20, 'scale'),
      }
    case 'delete_object':
      return { action: value.action, target: requiredText(value.target, 'object target', 100) }
    case 'set_player_script':
      return { action: value.action, value: requiredText(value.value, 'script', 12000) }
    default:
      throw new Error(`Unsupported change action: ${value.action}`)
  }
}

function parseFullState(value: Record<string, unknown>, current: AiGameSnapshot): AiProposal {
  if (!Array.isArray(value.objects) || value.objects.length > 40) {
    throw new Error('The local model returned an unsupported game-state proposal.')
  }

  const proposedObjects = new Map<string, Record<string, unknown>>()
  for (const rawObject of value.objects) {
    if (!isRecord(rawObject)) throw new Error('A proposed scene object is invalid.')
    const id = requiredText(rawObject.id, 'object id', 100)
    if (proposedObjects.has(id)) throw new Error(`The proposed scene repeats object id "${id}".`)
    proposedObjects.set(id, rawObject)
  }

  const changes: AiEdit[] = []
  if (typeof value.title === 'string' && value.title !== current.title) {
    changes.push(parseEdit({ action: 'set_game_title', value: value.title }))
  }
  if (value.duration !== undefined && value.duration !== current.duration) {
    changes.push(parseEdit({ action: 'set_duration', value: value.duration }))
  }
  const proposedGoal = value.goalCount ?? value.goal
  if (proposedGoal !== undefined && proposedGoal !== current.goalCount) {
    changes.push(parseEdit({ action: 'set_goal', value: proposedGoal }))
  }

  for (const object of current.objects) {
    const proposed = proposedObjects.get(object.id)
    if (!proposed) continue

    if (proposed.name !== undefined && proposed.name !== object.name) {
      changes.push(parseEdit({ action: 'rename_object', target: object.id, value: proposed.name }))
    }
    if (proposed.position !== undefined &&
      JSON.stringify(parsePosition(proposed.position)) !== JSON.stringify(object.position)) {
      changes.push(parseEdit({ action: 'move_object', target: object.id, position: proposed.position }))
    }
    if (typeof proposed.visible === 'boolean' && proposed.visible !== object.visible) {
      changes.push(parseEdit({ action: 'set_visibility', target: object.id, value: proposed.visible }))
    }
    if (proposed.kind !== undefined && proposed.kind !== object.kind) {
      throw new Error(`Changing the type of "${object.name}" is not supported.`)
    }
    if (proposed.color !== undefined && proposed.color !== object.color) {
      changes.push(parseEdit({ action: 'set_color', target: object.id, value: proposed.color }))
    }
    if (proposed.role !== undefined && proposed.role !== object.role) {
      changes.push(parseEdit({ action: 'set_role', target: object.id, value: proposed.role }))
    }
    if (proposed.rotation !== undefined &&
      JSON.stringify(parseVector(proposed.rotation, -3600, 3600, 'rotation')) !== JSON.stringify(object.rotation ?? [0, 0, 0])) {
      changes.push(parseEdit({ action: 'rotate_object', target: object.id, rotation: proposed.rotation }))
    }
    if (proposed.scale !== undefined &&
      JSON.stringify(parseVector(proposed.scale, 0.1, 20, 'scale')) !== JSON.stringify(object.scale ?? [1, 1, 1])) {
      changes.push(parseEdit({ action: 'scale_object', target: object.id, scale: proposed.scale }))
    }
  }

  const currentIds = new Set(current.objects.map((object) => object.id))
  for (const [id, proposed] of proposedObjects) {
    if (currentIds.has(id)) continue
    if (proposed.kind !== 'Sprite') throw new Error('AI proposals can only add sprite objects.')
    changes.push(parseEdit({
      action: 'add_sprite',
      name: proposed.name,
      role: proposed.role ?? 'decor',
      position: proposed.position,
      color: proposed.color ?? '#7a5cf0',
    }))
  }

  const proposedScript = value.script ?? value.playerScript
  if (typeof proposedScript === 'string' && proposedScript !== current.script) {
    changes.push(parseEdit({ action: 'set_player_script', value: proposedScript }))
  }

  if (changes.length > 8) {
    throw new Error(`The local model proposed ${changes.length} edits; ask for a smaller change (maximum 8).`)
  }
  return {
    reply: typeof value.reply === 'string' && value.reply.trim()
      ? value.reply.trim()
      : 'I drafted these game changes for your review.',
    changes,
  }
}

export function parseAiProposal(source: string, current?: AiGameSnapshot): AiProposal {
  const json = source.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw new Error('The local model returned invalid JSON. Please try a shorter or more specific request.')
  }

  if (!isRecord(value)) {
    throw new Error(`The local model returned an unsupported response: ${json.slice(0, 240)}`)
  }
  if (Array.isArray(value.changes) && value.changes.length <= 8) {
    const reply = requiredText(value.reply, 'reply', 1000)
    return { reply, changes: value.changes.map(parseEdit) }
  }
  if (current && Array.isArray(value.objects)) return parseFullState(value, current)
  throw new Error(`The local model returned an unsupported response: ${json.slice(0, 240)}`)
}

export function describeAiEdit(edit: AiEdit) {
  switch (edit.action) {
    case 'set_game_title': return `Set game title to "${edit.value}"`
    case 'set_duration': return `Set timer to ${edit.value} seconds`
    case 'set_goal': return `Set collection goal to ${edit.value}`
    case 'add_sprite': return `Add ${edit.role} sprite "${edit.name}" at (${edit.position.join(', ')})`
    case 'move_object': return `Move "${edit.target}" to (${edit.position.join(', ')})`
    case 'rename_object': return `Rename "${edit.target}" to "${edit.value}"`
    case 'set_color': return `Change "${edit.target}" color to ${edit.value}`
    case 'set_role': return `Set "${edit.target}" role to ${edit.value}`
    case 'set_visibility': return `${edit.value ? 'Show' : 'Hide'} "${edit.target}"`
    case 'rotate_object': return `Set "${edit.target}" rotation to (${edit.rotation.join(', ')})`
    case 'scale_object': return `Set "${edit.target}" scale to (${edit.scale.join(', ')})`
    case 'delete_object': return `Delete "${edit.target}"`
    case 'set_player_script': return 'Replace the player script'
  }
}
