import { mkdir, copyFile } from 'node:fs/promises'

await mkdir('output', { recursive: true })
await copyFile('dist/index.html','output/MoJian.html')
