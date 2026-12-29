// SPDX-License-Identifier: GPL-3.0-or-later
// Keep the 618-general export reproducible independently of add-on releases.
import base from './roster.js';
import extra from './mobile-roster.js';
export default {...base, mobile:Object.keys(extra.packs), packs:{...base.packs,...extra.packs},
  generals:[...base.generals,...extra.generals]};
