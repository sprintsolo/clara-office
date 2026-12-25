import type { NodePath, PluginObj } from '@babel/core'
import type { JSXElement } from '@babel/types'

const BUTTON = 'ApplicationMenuButton'

/** Puts the button of the application menu in front of the first quick action of GenOffice's row of ribbon tabs. */
export function menuButton(from: string) {
  let placed = false
  const plugin = ({ types: t }: typeof import('@babel/core')): PluginObj => ({
    visitor: {
      Program(program, { file }) {
        const hasClass = ({ openingElement }: JSXElement, name: string) =>
          openingElement.attributes.some(
            (attribute) =>
              attribute.type === 'JSXAttribute' &&
              attribute.name.name === 'className' &&
              !!attribute.value &&
              file.code
                .slice(attribute.value.start!, attribute.value.end!)
                .match(/[\w-]+/g)
                ?.includes(name),
          )
        const isQuickAction = ({ node }: NodePath) =>
          (node.type === 'JSXElement' && hasClass(node, 'qa-btn')) ||
          (node.type === 'JSXExpressionContainer' &&
            node.expression.type === 'Identifier' &&
            node.expression.name === 'quickActions')
        program.traverse({
          JSXElement(row) {
            if (!hasClass(row.node, 'ribbon-tabs')) return
            const first = (row.get('children') as NodePath[]).find(isQuickAction)
            if (!first) return
            first.insertBefore(
              t.jsxElement(t.jsxOpeningElement(t.jsxIdentifier(BUTTON), [], true), null, [], true),
            )
            program.unshiftContainer(
              'body',
              t.importDeclaration(
                [t.importSpecifier(t.identifier(BUTTON), t.identifier(BUTTON))],
                t.stringLiteral(from),
              ),
            )
            placed = true
            row.stop()
          },
        })
      },
    },
  })
  return { plugin, isPlaced: () => placed }
}
