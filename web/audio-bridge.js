// SPDX-License-Identifier: GPL-3.0-or-later
// Only the opt-in local resource panel imports the audio decoder and catalog.
let mixer;
export function useMixer(value){mixer=value;}
export const playCue = (cue,state) => mixer?.playCue(cue,state) ?? false;
export const stopVoice = () => mixer?.stopVoice();
