/* =====================================================================
 * DesignBridge Studio - 13-dsl-well.js
 * H. DSL syntax well - line numbers + restrained colouring.
 *
 * Part of the ordered ui/js/*.js chain: these files share one global
 * scope, so anything defined in an earlier file is visible here.
 * Load order is defined by ui/index.html and must not be changed.
 * ===================================================================== */

'use strict';

  /* =====================================================================
   * H. DSL SYNTAX WELL — line numbers + restrained token colouring
   * ===================================================================== */
  const DSL_KEYWORDS = new Set([
    'model', 'texture', 'design', 'bone', 'box', 'animation', 'key',
    'profile', 'solid', 'assembly', 'part', 'note', 'fill', 'noise',
    'gradient', 'brick', 'planks', 'checker', 'stripes', 'scatter',
    'veins', 'dither', 'bevel', 'outline', 'path', 'slot', 'hole',
    'circle', 'ellipse', 'rect', 'ngon', 'poly', 'revolve', 'extrude', 'loft',
  ]);

  function highlightDsl(src) {
    const lines = (src || '').split('\n');
    return lines.map((raw, i) => {
      const n = String(i + 1).padStart(2, '0');
      let body;
      const trimmed = raw.trim();
      if (!trimmed) {
        body = '<span>&nbsp;</span>';
      } else if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
        body = `<span class="tok-com">${escapeHtml(raw)}</span>`;
      } else {
        const indent = raw.match(/^\s*/)[0].replace(/ /g, '&nbsp;');
        let out = '';
        // tokenise: strings, hex colours, key=, numbers, words
        const re = /("[^"]*")|(#[0-9a-fA-F]{3,8})|([A-Za-z_][\w.]*)(?==)|(-?\d+\.?\d*)|([A-Za-z_][\w.$]*)|(\s+)|(.)/g;
        let mt, first = true;
        while ((mt = re.exec(trimmed)) !== null) {
          const [all, str, hex, attr, num, word, ws, other] = mt;
          if (str) out += `<span class="tok-str">${escapeHtml(str)}</span>`;
          else if (hex) out += `<span class="tok-hex">${escapeHtml(hex)}</span>`;
          else if (attr) out += `<span class="tok-attr">${escapeHtml(attr)}</span>`;
          else if (num) out += `<span class="tok-num">${escapeHtml(num)}</span>`;
          else if (word) {
            const cls = first && DSL_KEYWORDS.has(word.toLowerCase()) ? 'tok-key'
                      : DSL_KEYWORDS.has(word.toLowerCase()) ? 'tok-key' : 'tok-name';
            out += `<span class="${cls}">${escapeHtml(word)}</span>`;
          } else if (ws) out += ws.replace(/ /g, '&nbsp;');
          else out += escapeHtml(other || '');
          if (!ws) first = false;
        }
        body = `<span>${indent}${out}</span>`;
      }
      return `<div class="dsl-line"><span class="dsl-gutter">${n}</span>${body}</div>`;
    }).join('');
  }

  /* What each mode does, with a worked example per track, so it is obvious
   * which one to reach for. Shown under the mode switcher. */
  const MODE_INFO = {
    edit: {
      title: 'EDIT — adjust what you already have',
      icon: 'edit_note',
      keeps: 'kept and modified',
      keepsClass: 'text-emerald-300',
      gives: 'the same asset, changed',
      example: {
        model: 'Make the arms reach past the knees and add a glowing red visor across the head.',
        prop: 'Thicken the wall to 3mm and raise the body to 110mm.',
        texture: 'Add heavier rust pitting and make the veins stronger.',
      },
    },
    new_take: {
      title: 'NEW TAKE — throw it away and start fresh',
      icon: 'auto_awesome',
      keeps: 'discarded entirely',
      keepsClass: 'text-amber-300',
      gives: 'a brand-new asset',
      example: {
        model: 'A squat four-legged beetle drone, dark carapace, two amber sensor eyes.',
        prop: 'A wide shallow bowl, 140mm across, 40mm tall, 3mm wall.',
        texture: 'Mossy cobblestone: grey stone with green moss in the cracks.',
      },
    },
    fix: {
      title: 'FIX — repair the errors, change nothing else',
      icon: 'build',
      keeps: 'kept, errors repaired',
      keepsClass: 'text-emerald-300',
      gives: 'the same asset, compiling',
      example: {
        model: 'Give every box real thickness and reconnect the pivots to their parents.',
        prop: 'Close the profile so the solid is watertight.',
        texture: 'Correct the layer names the compiler rejected.',
      },
    },
  };

