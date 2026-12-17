# Web Weather attribution and reuse boundaries

LifeBoard’s React weather work references **Web Weather** by **greywen and contributors**. The author publishes the design notes as **文过其实**. The source reference is [greywen/web-weather at 69ec744ffaafee2483ae997c0689129609102816](https://github.com/greywen/web-weather/tree/69ec744ffaafee2483ae997c0689129609102816). The pinned [English README](https://github.com/greywen/web-weather/blob/69ec744ffaafee2483ae997c0689129609102816/README.md#license) and [Chinese README](https://github.com/greywen/web-weather/blob/69ec744ffaafee2483ae997c0689129609102816/README.zh.md) designate the project as MIT. The pinned tree has no standalone copyright, license or notice file. This acknowledgement records the available attribution; it does not assert a missing copyright year or define the rights in assets bundled by the upstream repository.

Technical references: [做了一个网页天气可视化](https://www.cnblogs.com/greywen/p/19702808) describes the layered Canvas/CSS architecture, transition handling and weather controls. [做了一个网页天气可视化 2](https://www.cnblogs.com/greywen/p/19786381) describes procedural audio, hail and sandstorm effects, and the forecast timeline. The article prose, code excerpts, and screenshots are not copied into LifeBoard.

## Scope of the MIT notice

This notice accompanies any upstream source-code adaptation in the weather presentation, such as the scene/control layout, weather settings and timeline behavior, or procedural render routines. It does not grant or imply a license for images, sounds, videos, fonts, map tiles, hosted data, or the demo’s branding.

### MIT License — standard terms for the source designation above

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Cloud and fog textures: excluded

The pinned [CSS](https://github.com/greywen/web-weather/blob/69ec744ffaafee2483ae997c0689129609102816/app/globals.css) references five cloud/smoke files. All five were added in [d9c284285025b373bc7701abe0d0867c646f839f](https://github.com/greywen/web-weather/commit/d9c284285025b373bc7701abe0d0867c646f839f) under the Git author display name `gray`, with a generic resources commit message. The five are unchanged through the pinned revision. No image credit appears in the introduction, subsequent README acknowledgements, or embedded metadata. The project-level MIT wording was added later in [1cdd134](https://github.com/greywen/web-weather/commit/1cdd134). Neither post identifies the origin or license of these files; runtime-generated Canvas sprites described in the posts are distinct from the static images.

| Pinned source path | Dimensions | SHA-256 | Provenance decision |
| --- | --- | --- | --- |
| `public/images/clouds_1.png` | 1000 × 509 | `f2c0f254a5a34416d199a65291e5e77cb63e150414d2cdb6f247c74d6c85ae10` | No asset author or grant verified; excluded |
| `public/images/clouds_2.png` | 1000 × 447 | `308c4bfb651595468dd63b505f38fd691ecc42b6582dcec6432c512d34850964` | No asset author or grant verified; excluded |
| `public/images/clouds_3.png` | 1579 × 341 | `2d5b68b9ecde4d35ae906032c877a7e74dc49ec46de76bd6ffc02e784a89d6f2` | No asset author or grant verified; excluded |
| `public/images/smoke_1.jpg` | 1600 × 1000 | `fee1593859017604c80f2fd66b25810f2ee93003b643ddb7e433b02315c38b09` | JFIF format signature only; no asset author or grant verified; excluded |
| `public/images/smoke_2.png` | 1920 × 1038 | `17d4250e1091b02032b6e0c85b43a75d8d3d00e5b2cb6637357d55c6d7a175f1` | No asset author or grant verified; excluded |

LifeBoard uses its own cloud and fog rendering rather than shipping or hotlinking these textures. The upstream prerecorded audio samples, map imagery and service clients are also excluded.

## Independent components and integration

- [React and React DOM](https://github.com/react/react/blob/main/LICENSE) are independently MIT-licensed. Use the notices in the installed packages (`node_modules/react/LICENSE` and `node_modules/react-dom/LICENSE`) for the locked versions. Their upstream rights are separate from the Web Weather source designation.
- The weather workspace pins Next.js 16.5.3, React and React DOM 19.2.9, Tailwind CSS 4.3.0, Lucide React 0.563.0, and Fontsource Inter Variable 5.2.8. Next.js uses App Router but ships as static files. The independent Vue app is unchanged outside its Weather host.
- Lucide uses [ISC with Feather-derived MIT notices](https://github.com/lucide-icons/lucide/blob/main/LICENSE). Inter is independently sourced from the open [OFL 1.1 font](https://github.com/rsms/inter/blob/master/LICENSE.txt) with full license; no font is borrowed from Web Weather. Framers are native browser transitions (the upstream manifests list Framer Motion, but the pinned Weather controls do not import it). Leaflet and third-party tiles are not loaded; LifeBoard provides city search and selection using its existing services.
- LifeBoard owns location consent, weather provider requests, and the saved-city flows. Web Weather’s demo GPS, external map/geocoding calls, automatic location defaults, and storage keys are not carried into the integration. Audio continues to require an explicit opt-in.
