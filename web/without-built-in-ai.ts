import type { NodePath, PluginObj } from '@babel/core'
import type { JSXElement, JSXFragment } from '@babel/types'

export interface BuiltInAi {
  marks: {
    classes: string[]
    components: string[]
    cmdValues: string[]
    buttonIcons: string[]
    trueOptions: string[]
  }
  buttonWrappers: string[]
  separators: string[]
  labels: string[]
}

const nameOf = ({ node }: NodePath<JSXElement>) =>
  node.openingElement.name.type === 'JSXIdentifier' ? node.openingElement.name.name : ''

const isContent = (path: NodePath) =>
  !(path.isJSXText() && !path.node.value.trim()) &&
  !(path.isJSXExpressionContainer() && path.get('expression').isJSXEmptyExpression())

function enclosingChild(path: NodePath): NodePath {
  const parent = path.parentPath!
  if (parent.isJSXElement() || parent.isJSXFragment()) return path
  if (
    parent.isJSXExpressionContainer() ||
    (parent.isLogicalExpression({ operator: '&&' }) && path.key === 'right')
  )
    return enclosingChild(parent)
  throw path.buildCodeFrameError('The built-in AI cannot be taken out from here.')
}

export function withoutBuiltInAi({ marks, buttonWrappers, separators, labels }: BuiltInAi) {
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
        const take = (path: NodePath): void => {
          const child = enclosingChild(path)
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
        const look = (kind: keyof typeof marks, carried: string[], path: NodePath) => {
          const name = marks[kind].find((each) => carried.includes(each))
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
          ObjectProperty({ node: { key, value }, parentPath }) {
            const call = parentPath.parentPath
            const isOn = value.type === 'BooleanLiteral' && value.value
            if (isOn && key.type === 'Identifier' && call?.isCallExpression())
              look('trueOptions', [key.name], call)
          },
        })
        for (const { mark, path } of found) {
          if (path.find((p) => p.removed)) continue
          take(path)
          unused.delete(mark)
        }
      },
    },
  }
  return { plugin, unused }
}
