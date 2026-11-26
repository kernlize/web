/**
 * What a stack's buttons say. Opening a stack installs every applet it names and
 * opens the ticked ones (D-073), so the main button has to say both numbers: a
 * person reading `Open 1` on a seven-applet stack cannot tell that six more are
 * being installed behind it.
 */

/**
 * The main button's words for a stack, by how many of its applets are ticked.
 *
 * @param opens - Applets the person ticked, which open a window.
 * @param total - Applets in the stack; every one of them is installed.
 * @returns The button's words, such as `Open 1 · install 6 more`.
 * @example
 * ```ts
 * stackOpenWords(1, 7); // 'Open 1 · install 6 more'
 * stackOpenWords(7, 7); // 'Open all 7'
 * stackOpenWords(0, 7); // 'Install all 7'
 * ```
 */
export function stackOpenWords(opens: number, total: number): string {
  if (total <= 1) return opens === 0 ? 'Install it' : 'Open it';
  if (opens === 0) return `Install all ${total}`;
  const installs = total - opens;
  return installs === 0 ? `Open all ${total}` : `Open ${opens} · install ${installs} more`;
}

/**
 * The same button, said to a screen reader: what opens and what is installed
 * without a window, in one sentence naming the stack.
 *
 * @param title - The stack's title, as its publisher wrote it.
 * @param opens - Applets the person ticked, which open a window.
 * @param total - Applets in the stack; every one of them is installed.
 * @returns The button's accessible name.
 * @example
 * ```ts
 * stackOpenLabel('Rocket Stack', 1, 7); // 'Open 1 of the 7 in Rocket Stack, installing the other 6'
 * ```
 */
export function stackOpenLabel(title: string, opens: number, total: number): string {
  if (total <= 1) return opens === 0 ? `Install the applet in ${title} without opening it` : `Open the applet in ${title}`;
  if (opens === 0) return `Install all ${total} applets in ${title} without opening any`;
  const installs = total - opens;
  return installs === 0 ? `Open all ${total} applets in ${title}` : `Open ${opens} of the ${total} in ${title}, installing the other ${installs}`;
}

/**
 * The words of the button that installs a whole stack and opens nothing, so its
 * applets wait in **Yours** until something asks them for work (D-073, D-074).
 *
 * @param total - Applets in the stack.
 * @returns The button's words, such as `Install all 7`.
 * @example
 * ```ts
 * stackInstallWords(7); // 'Install all 7'
 * ```
 */
export function stackInstallWords(total: number): string {
  return total <= 1 ? 'Install it' : `Install all ${total}`;
}

/**
 * The install button, said to a screen reader.
 *
 * @param title - The stack's title, as its publisher wrote it.
 * @param total - Applets in the stack.
 * @returns The button's accessible name.
 * @example
 * ```ts
 * stackInstallLabel('Rocket Stack', 7); // 'Install all 7 applets in Rocket Stack without opening any'
 * ```
 */
export function stackInstallLabel(title: string, total: number): string {
  return total <= 1 ? `Install the applet in ${title} without opening it` : `Install all ${total} applets in ${title} without opening any`;
}
