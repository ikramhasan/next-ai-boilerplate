# Third-party notices

This project is licensed under the MIT License ([LICENSE](./LICENSE)). It
includes material from the projects below, which remain under their own
licenses. Their notices are reproduced here as those licenses require.

Packages installed from npm are not part of this repository. Each one carries
its own license in `node_modules`, and `pnpm licenses:check` enforces the
allowed licenses in CI ([`scripts/check-licenses.mts`](./scripts/check-licenses.mts)).

| Material                                        | Where                                         | Source                                                                                                | License    |
| ----------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------- |
| Agent skills (22)                               | `.agents/skills/` (see `skills-lock.json`)    | [emilkowalski/skills](https://github.com/emilkowalski/skills)                                         | MIT        |
| Agent skill `make-interfaces-feel-better`       | `.agents/skills/make-interfaces-feel-better/` | [jakubkrehel/make-interfaces-feel-better](https://github.com/jakubkrehel/make-interfaces-feel-better) | MIT        |
| shadcn/ui components, restyled                  | `src/components/ui/`                          | [shadcn-ui/ui](https://github.com/shadcn-ui/ui)                                                       | MIT        |
| HeroUI v3 theme values (colors, radii, easings) | `src/app/globals.css`                         | [heroui-inc/heroui](https://github.com/heroui-inc/heroui)                                             | Apache-2.0 |
| Geist and Geist Mono fonts                      | `src/lib/chat-export/typst/fonts/`            | [vercel/geist-font](https://github.com/vercel/geist-font)                                             | OFL-1.1    |
| Noto Sans Bengali font                          | `src/lib/chat-export/typst/fonts/`            | [notofonts/bengali](https://github.com/notofonts/bengali)                                             | OFL-1.1    |

The fonts' licenses sit beside them (`Geist-OFL.txt`,
`NotoSansBengali-OFL.txt`) and travel with them.

---

## emilkowalski/skills

The skills in `.agents/skills/` whose `source` in `skills-lock.json` is
`emilkowalski/skills`.

```
MIT License

Copyright (c) 2026 Emil Kowalski

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## jakubkrehel/make-interfaces-feel-better

`.agents/skills/make-interfaces-feel-better/`.

```
MIT License

Copyright (c) 2026 Jakub Krehel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## shadcn/ui

The components in `src/components/ui/` started as shadcn/ui components
(`pnpm ui:add`) and were restyled by hand. `patches/@shadcn__react@0.3.1.patch`
changes the built code of the `@shadcn/react` package (the message scroller),
from the same project under the same license, and quotes parts of it.

```
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## HeroUI

The design tokens in `src/app/globals.css` follow the HeroUI v3 default
theme. The values were adapted (renamed onto shadcn/ui token names and
extended); no HeroUI source code is included.

```
Copyright 2025 NextUI Inc.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```
