/**
 * @file composables/useFooterPanel.js
 *
 * What the footer of the diff preview shows besides its buttons.
 *
 * Undo and Thank each take the footer for a panel, and each leaves a notice
 * behind. One state serves both, so two panels cannot be open together and a
 * new action replaces the last notice instead of stacking under it.
 */

const { ref, watch } = require( 'vue' );

/**
 * @param {import('vue').Ref<?Object>} item The feed item on show.
 * @return {{panel: import('vue').Ref<?string>, notice: import('vue').Ref<?Object>}}
 *   The panel that is open (`undo`, `thank` or null), and what became of the
 *   last action: `{ type, text }`, or null.
 */
function useFooterPanel( item ) {
	const panel = ref( null );
	const notice = ref( null );

	// Each edit starts clean: its panel and its notices are not the next
	// edit's.
	watch( () => item.value && item.value.revid, () => {
		panel.value = null;
		notice.value = null;
	} );

	return { panel, notice };
}

module.exports = { useFooterPanel };
