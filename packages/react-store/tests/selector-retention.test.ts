// @vitest-environment node

import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { it } from 'vitest'

it('releases the first render selection while the component stays mounted', async () => {
  await promisify(execFile)(
    process.execPath,
    [
      '--expose-gc',
      fileURLToPath(
        new URL('./fixtures/selector-retention.mts', import.meta.url),
      ),
    ],
    { env: { ...process.env, NODE_ENV: 'production' } },
  )
})
