import { X509Certificate } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const LIST =
  'https://raw.githubusercontent.com/mozilla-firefox/firefox/release/security/nss/lib/ckfw/builtins/certdata.txt'

const bytesOf = (object, attribute) => {
  const [, octal] = new RegExp(`^${attribute} MULTILINE_OCTAL\\n([^]*?)^END`, 'm').exec(object)
  return Buffer.from(Array.from(octal.matchAll(/\\(\d{3})/g), ([, digits]) => parseInt(digits, 8)))
}
const identityOf = (object) =>
  ['CKA_ISSUER', 'CKA_SERIAL_NUMBER'].map((each) => bytesOf(object, each).toString('hex')).join()

export function rootsForPeople(certdata) {
  const objects = certdata.split(/^CKA_CLASS CK_OBJECT_CLASS /m)
  const ofClass = (name) => objects.filter((object) => object.startsWith(`${name}\n`))
  const trusted = new Set(
    ofClass('CKO_NSS_TRUST')
      .filter((object) =>
        /^CKA_TRUST_EMAIL_PROTECTION CK_TRUST CKT_NSS_TRUSTED_DELEGATOR$/m.test(object),
      )
      .map(identityOf),
  )
  return ofClass('CKO_CERTIFICATE')
    .filter((object) => !/^CKA_NSS_EMAIL_DISTRUST_AFTER MULTILINE_OCTAL$/m.test(object))
    .filter((object) => trusted.has(identityOf(object)))
    .map((object) => ({
      name: /^CKA_LABEL UTF8 "(.*)"$/m.exec(object)[1],
      fingerprint: new X509Certificate(bytesOf(object, 'CKA_VALUE')).fingerprint256,
    }))
    .sort((a, b) => (a.fingerprint < b.fingerprint ? -1 : 1))
}

const moduleOf = (roots) => `/*
 * Taken from the root certificates of Mozilla by web/scripts/trusted-roots.mjs: ${LIST}
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */
export const TRUSTED_ROOTS: ReadonlyMap<string, string> = new Map([
${roots.map(({ name, fingerprint }) => `  [\n    '${fingerprint}',\n    ${JSON.stringify(name)},\n  ],`).join('\n')}
])
`

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const response = await fetch(LIST)
  if (!response.ok) throw new Error(`${LIST}: ${response.status}`)
  const roots = rootsForPeople(await response.text())
  if (roots.length < 40) throw new Error(`only ${roots.length} roots: the list has another form`)
  const { format, resolveConfig } = await import('prettier')
  const path = fileURLToPath(new URL('../pdf/trusted-roots.ts', import.meta.url))
  writeFileSync(
    path,
    await format(moduleOf(roots), { ...(await resolveConfig(path)), filepath: path }),
  )
  console.log(`${roots.length} roots`)
}
