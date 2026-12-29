import type { NodePath, PluginObj } from '@babel/core'
import { nullLiteral, type ArrayExpression, type JSXElement, type JSXFragment } from '@babel/types'

type Mark =
  'classes' | 'components' | 'cmdValues' | 'buttonIcons' | 'trueOptions' | 'messages' | 'calls'

export interface BuiltInAi {
  marks: Partial<Record<Mark, string[]>>
  buttonWrappers?: string[]
  separators?: string[]
  labels?: string[]
}

const nameOf = ({ node }: NodePath<JSXElement>) =>
  node.openingElement.name.type === 'JSXIdentifier' ? node.openingElement.name.name : ''

const isContent = (path: NodePath) =>
  !(path.isJSXText() && !path.node.value.trim()) &&
  !(path.isJSXExpressionContainer() && path.get('expression').isJSXEmptyExpression())

function enclosingChild(path: NodePath): NodePath {
  const parent = path.parentPath!
  if (parent.isJSXElement() || parent.isJSXFragment() || parent.isReturnStatement()) return path
  if (
    parent.isJSXExpressionContainer() ||
    (parent.isLogicalExpression({ operator: '&&' }) && path.key === 'right')
  )
    return enclosingChild(parent)
  throw path.buildCodeFrameError('The built-in AI cannot be taken out from here.')
}

const isInList = (path: NodePath) => !!path.parentPath?.isArrayExpression()

function takeFromList(entry: NodePath) {
  const list = entry.parentPath!.node as ArrayExpression
  entry.remove()
  const onlySeparatorsAreLeft = list.elements.every((each) => each?.type === 'NullLiteral')
  if (onlySeparatorsAreLeft) list.elements = []
}

export function withoutBuiltInAi({
  marks,
  buttonWrappers = [],
  separators = [],
  labels = [],
}: BuiltInAi) {
  const unused = new Set(
    Object.entries(marks).flatMap(([kind, names]) => names.map((name) => `${kind}: ${name}`)),
  )

  const plugin: PluginObj = {
    visitor: {
      Program(program, { file }) {
        const words = ({ node }: NodePath<JSXElement>, attribute: string): string[] => {
          const found = node.openingElement.attributes.find(
            (a) => a.type === 'JSXAttribute' && a.name.name === attribute,
          )
          if (found?.type !== 'JSXAttribute' || !found.value) return []
          return file.code.slice(found.value.start!, found.value.end!).match(/[\w-]+/g) ?? []
        }
        const hasClass = (path: NodePath, classes: string[]) =>
          path.isJSXElement() && words(path, 'className').some((word) => classes.includes(word))

        const idle = [...separators, ...labels]
        const emptied = new WeakSet<NodePath>()
        const take = (path: NodePath): void => {
          if (path.isExpressionStatement()) return void path.remove()
          if (isInList(path)) return takeFromList(path)
          const child = enclosingChild(path)
          if (child.parentPath!.isReturnStatement()) {
            emptied.add(child)
            child.replaceWith(nullLiteral())
            return
          }
          const parent = child.parentPath as NodePath<JSXElement | JSXFragment>
          const siblings = parent.get('children').filter(isContent)
          const at = siblings.findIndex(({ node }) => node === child.node)
          const rest = siblings.toSpliced(at, 1)
          if (
            (at === 0 && hasClass(parent, buttonWrappers)) ||
            (parent.isJSXFragment() ? !rest.length : rest.every((s) => hasClass(s, idle)))
          )
            return take(parent)
          child.remove()
          const separatesWhatFollows = rest.every((s) => hasClass(s, separators))
          if (separatesWhatFollows) return
          const [before, after] = [siblings[at - 1], siblings[at + 1]]
          const separates = (sibling?: NodePath) => !sibling || hasClass(sibling, separators)
          if (separates(before) && separates(after)) (after ?? before)!.remove()
        }

        const found: { mark: string; path: NodePath }[] = []
        const look = (kind: Mark, carried: string[], path: NodePath) => {
          const name = marks[kind]?.find((each) => carried.includes(each))
          if (name) found.push({ mark: `${kind}: ${name}`, path })
        }
        program.traverse({
          JSXElement(path) {
            const classes = words(path, 'className')
            look('classes', classes, path)
            look('components', [nameOf(path)], path)
            look('cmdValues', words(path, 'cmd'), path)
            const button = path.findParent((p) => p.isJSXElement() && nameOf(p) === 'button')
            if (button) look('buttonIcons', classes, button)
          },
          CallExpression(path) {
            const { callee, arguments: args } = path.node
            const named = callee.type === 'MemberExpression' ? callee.property : callee
            if (named.type !== 'Identifier') return
            if (path.parentPath.isExpressionStatement())
              look('calls', [named.name], path.parentPath)
            const [key] = args
            if (named.name !== 't' || key?.type !== 'StringLiteral') return
            const labelled = path.findParent((p) => p.isJSXElement() || isInList(p))
            if (labelled) look('messages', [key.value], labelled)
          },
          ObjectProperty({ node: { key, value }, parentPath }) {
            const call = parentPath.parentPath
            const isOn = value.type === 'BooleanLiteral' && value.value
            if (isOn && key.type === 'Identifier' && call?.isCallExpression())
              look('trueOptions', [key.name], call)
          },
          ArrayExpression(path) {
            const [first, second] = path.node.elements
            if (
              path.node.elements.length === 2 &&
              first?.type === 'StringLiteral' &&
              second?.type === 'StringLiteral' &&
              isInList(path)
            )
              look('cmdValues', [first.value], path)
          },
        })
        for (const { mark, path } of found) {
          if (path.find((p) => p.removed || emptied.has(p))) continue
          take(path)
          unused.delete(mark)
        }
      },
    },
  }
  return { plugin, unused }
}
