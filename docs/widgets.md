# Widget design system

How every piece of the Operator looks and behaves, so that core widgets and extension widgets feel like one
app. The styles are in `public/operator/widgets.css`. Use those classes and add nothing global.

## The canvas
The **Race** item in the menu is the dashboard: a blank canvas where the Operator places and sizes widgets
(`public/operator/canvas.js`, grid maths in `public/operator/grid.js`).
- The **✎ edit** button in the header shows the grid, and the header becomes the edit toolbar: **Add**,
  **Start from…**, **Clear** and **Done**. The canvas doesn't move. In edit mode:
  - click **+ Widget** to add one at the bottom, at its default size;
  - drag a widget to move it;
  - drag its bottom-right corner to resize it;
  - ✕ (bottom left) takes it off the dashboard.

  **Done** leaves edit mode; Esc does too.
- The grid is 12 columns by rows of 20 px, with 16 px gaps. Widgets snap to it, push the ones they land on
  down, and float up to close gaps.
- It's kept on that device, so the laptop and the phone can each have their own.
- **Start from…** loads a preset (`public/operator/layouts/<name>.json`, a list of
  `{ id, x, y, w, h }`). A new device starts blank, unless `"layout"` in `minirc.config.json` names a preset.
- Every widget gets the same card (`article.widget`). A widget never draws its own border or outer spacing.
  If it's sized smaller than its content, its body scrolls.
- A widget declares its default size in its module: `{ id, label, size: { w, h } }`.
- Below 900 px wide, the widgets stack in reading order at their natural height, and editing is off.

## Widget or page?
| | Widget (dashboard) | Page (menu item) |
|---|---|---|
| For | doing things during a race | setting things up |
| Size | the Operator sizes it; must work from 4 columns wide | full width, up to 980 px |
| Has | live state + the one or two actions needed now | everything about the module |
| Settings | never: link to the page with **Manage** | yes |

One module can have both. Cars, for example, has the Car status widget and the Cars & transponders page.

## Anatomy of a widget
```html
<header class="w-head">
  <h2>Heat planner <span class="sub">3 waiting</span></h2>
  <div class="w-actions"><button class="btn sm">Manage</button></div>
</header>
<!-- body: the widget's content -->
<div class="w-foot">Last read: 43933 → Car 1 at 10:41</div>
```
- **Head** (required): the title is short and in plain words. Put a count or a name in `.sub`, never after a
  separator such as " · ". Small actions go on the right in `.w-actions`.
- **Body**: the content.
- **Foot** (optional): one quiet line of live data in monospace.

## Rules
1. **At most one `.btn.primary` per widget**: the thing to do next (Send to grid, Put in Next heat).
   **Start** uses `.btn.go`.
2. **States, shown the same way everywhere:**
   - empty: `.empty` with one sentence on what to do (e.g. "No one in line. People join at /kiosk.");
   - needs attention: the `!` mark (`.bang`) next to the item, and `.is-warn` on a chip or on the whole
     widget (e.g. a car without a transponder);
   - error from the server: `.err` under the action that caused it;
   - disabled: `disabled` on the button, plus a `title` that says why.
3. **Colour has meaning:**
   - `--accent`: the club colour, for the primary action, what's current or best, and live;
   - `--ok`: connected or done;
   - `--warn`: needs attention.

   Text uses `--fg`, `--fg-60` for secondary and `--fg-35` for hints. Don't add other colours.
4. **Type:**
   - titles are `h2`: 12 px, uppercase, tracked;
   - body text is 15 px;
   - numbers that change use `.tnum` (tabular);
   - live data lines use monospace.
5. **No separators.** No " · ", " | " or " / " between pieces of text. Use `.sub`, commas, or plain words
   ("race at 10:02", "17 laps, best 6.209").
6. **Cars** are labelled with `carLabel(car)` from `/client.js`: "Car 3", or "Red Bull (car 3)" (3 is the car's
   `number`, not its `id`). Always show the
   car's colour swatch (`.sw`) next to it.
7. **A widget never stores settings.** It reads `ctx` and sends commands. Its own preferences (none yet)
   stay on the device.
8. **Pages** use the same head, type and form pieces inside `.page`.

## Pieces
| class | what |
|---|---|
| `.w-head`, `.w-actions`, `.w-foot` | widget head, its actions, the quiet foot line |
| `h2`, `.sub`, `.hint`, `.empty`, `.err` | title, count/name next to it, small help text, empty state, error |
| `.btn` (+ `.primary`, `.go`, `.sm`, `.icon`, `.danger`), `.btns` | buttons, and a row of them |
| `label`, `input`, `select`, `textarea`, `.field`, `.row2`, `.seg` | form pieces; `.seg` = segmented choice (`button.on`) |
| `.list-row` | a row in a list with a top divider |
| `.chips`, `.chip` (+ `.is-warn`) | small labelled items, e.g. the cars |
| `.kv` (`dl` with `dt`/`dd`) | label and value pairs |
| `.sw` | colour swatch |
| `.bang` | `!` mark (from `BANG` in `/operator/ui.js`) |
| `.dot` (+ `.ok`) | status light |
| `.log-box` | scrolling monospace text |

## Writing one
```js
// public/operator/panels/my-widget.js  (or /ext/<extension>/my-widget.js for an extension)
import { esc } from '/client.js';
export default {
  id: 'my-widget',
  mount(el, ctx) {
    el.innerHTML = `<header class="w-head"><h2>Laps <span class="sub" id="n">0</span></h2></header><div id="body" class="empty">No heat yet.</div>`;
    ctx.on('state', (s) => { el.querySelector('#n').textContent = s.leaderLaps; });
  },
};
```
Then list it in a module's `widgets` with a default size (`src/server/operator.ts`, or `ctx.operator()` in an
extension). It shows up in the **Add** row of the canvas.
