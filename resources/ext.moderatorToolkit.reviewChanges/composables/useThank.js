/**
 * @file composables/useThank.js
 *
 * Thank for the edit on show in the diff preview.
 *
 * The API reports a repeat thanks as a success, so it cannot say that an edit
 * was thanked already. That is known here, from this session and from the
 * cookie that the diff and history pages keep.
 */

const { ref } = require( 'vue' );
const { useFooterPanel } = require( './useFooterPanel.js' );

// Set once the reader has confirmed a thanks, so later ones go out at once.
const CONFIRMED_OPTION = 'moderatortoolkit-reviewchanges-thanks-confirmed';
const SOURCE = 'review-changes';

/**
 * @return {?{confirmationRequired: boolean, sendToBots: boolean}} The wiki's
 *   Thanks settings, or null where Thanks is not installed.
 */
function getConfig() {
	return mw.config.get( 'wgModeratorToolkitReviewChangesThanks' ) || null;
}

/**
 * Whether the preview offers a thanks for this edit. These are the cases
 * where the API would refuse, apart from the ones that only the server knows.
 *
 * @param {?Object} item A feed item.
 * @return {boolean}
 */
function canThank( item ) {
	const config = getConfig();
	if ( !config || !item || !item.user || !mw.user.isNamed() ) {
		return false;
	}

	if ( item.user === mw.config.get( 'wgUserName' ) ) {
		return false;
	}

	// An address has no account to thank. A temporary account has one, as on
	// the diff page. The API refuses it once it has expired.
	if ( mw.util.isIPAddress( item.user, true ) ) {
		return false;
	}

	return config.sendToBots || !item.bot;
}

/**
 * @return {boolean} Whether the reader has confirmed a thanks here before.
 */
function hasConfirmedBefore() {
	const value = mw.user.options.get( CONFIRMED_OPTION, false );
	return value === true || value === 1 || value === '1';
}

/**
 * Send the thanks. A jQuery promise gives an `await` only the first value it
 * rejects with, thus the API response would be lost. This keeps both.
 *
 * @param {Object} item A feed item.
 * @return {Promise<{type: string, text: ?string}>} How it went. The type is
 *   `thanked` or `error`. The text is the name of the editor thanked, or the
 *   reason of an `error`, where the API gave one.
 */
function thankEdit( item ) {
	return new Promise( ( resolve ) => {
		new mw.Api().postWithToken( 'csrf', {
			action: 'thank',
			rev: item.revid,
			source: SOURCE,
			errorformat: 'plaintext',
			formatversion: 2
		} ).then(
			( response ) => {
				const result = response && response.result;
				if ( result && result.success ) {
					resolve( { type: 'thanked', text: result.recipient || item.user } );
					return;
				}
				resolve( { type: 'thank-error', text: null } );
			},
			( code, data ) => {
				const errors = data && data.errors;
				const text = errors && errors[ 0 ] && errors[ 0 ].text;
				resolve( {
					type: 'thank-error',
					text: text || ( typeof code === 'string' ? code : null )
				} );
			}
		);
	} );
}

/**
 * @param {{type: string, text: ?string}} result
 */
function notifyAway( result ) {
	if ( result.type === 'thanked' ) {
		mw.notify(
			mw.msg( 'moderator-toolkit-review-changes-thank-success', result.text ),
			{ type: 'success' }
		);
	} else {
		mw.notify(
			mw.msg( 'moderator-toolkit-review-changes-thank-error', result.text || '' ),
			{ type: 'error' }
		);
	}
}

/**
 * The thanks for the edit on show.
 *
 * @param {import('vue').Ref<?Object>} item The feed item on show.
 * @param {Object} [footer] The footer state, to share with Undo.
 * @return {Object} The thanks state and its controls.
 */
function useThank( item, footer = useFooterPanel( item ) ) {
	const isSending = ref( false );
	// Revisions that this reader has thanked since the page loaded.
	const thankedIds = new Set();
	// The cookie of the Thanks extension, once its module has loaded. Where
	// it does not load, this session's thanks are all that is known.
	let cookie = null;

	if ( getConfig() ) {
		mw.loader.using( 'ext.thanks' ).then(
			() => {
				cookie = mw.thanks && mw.thanks.thanked;
			},
			() => {}
		);
	}

	function hasThanked( revid ) {
		return thankedIds.has( revid ) || !!( cookie && cookie.contains( String( revid ) ) );
	}

	function remember( revid ) {
		thankedIds.add( revid );
		if ( cookie ) {
			cookie.push( String( revid ) );
		}
	}

	/**
	 * Thank, or ask first. The first thanks the reader sends here is
	 * confirmed. The ones after it go out at once.
	 */
	function start() {
		if ( !item.value ) {
			return;
		}

		if ( hasThanked( item.value.revid ) ) {
			footer.panel.value = null;
			footer.notice.value = { type: 'already-thanked', text: item.value.user };
			return;
		}

		footer.notice.value = null;

		const config = getConfig();
		if ( config && config.confirmationRequired && !hasConfirmedBefore() ) {
			footer.panel.value = 'thank';
			return;
		}

		send();
	}

	function cancel() {
		// The thanks is on its way, and its result must be seen.
		if ( isSending.value ) {
			return;
		}

		if ( footer.panel.value === 'thank' ) {
			footer.panel.value = null;
		}
	}

	/**
	 * Remember that the reader has confirmed, for the next time. A failure to
	 * save only means the reader is asked again.
	 *
	 * @return {Promise<void>}
	 */
	async function rememberConfirmation() {
		mw.user.options.set( CONFIRMED_OPTION, '1' );
		await new mw.Api().saveOption( CONFIRMED_OPTION, '1' ).then( null, () => {} );
	}

	/**
	 * Thank the editor of the edit on show.
	 *
	 * @return {Promise<void>}
	 */
	async function send() {
		if ( isSending.value || !item.value ) {
			return;
		}

		const target = item.value;
		const wasConfirming = footer.panel.value === 'thank';
		isSending.value = true;

		let result;
		try {
			result = await thankEdit( target );
		} finally {
			isSending.value = false;
		}

		if ( result.type === 'thanked' ) {
			remember( target.revid );
			if ( wasConfirming && !hasConfirmedBefore() ) {
				rememberConfirmation();
			}
		}

		// The reader moved on while the thanks was on its way. Say how it went,
		// but not on the edit now on show. A failure must not pass unseen: the
		// reader could think the editor was thanked.
		if ( !item.value || item.value.revid !== target.revid ) {
			notifyAway( result );
			return;
		}

		footer.panel.value = null;
		footer.notice.value = result;
	}

	return {
		cancel,
		confirm: send,
		isSending,
		start
	};
}

module.exports = { canThank, thankEdit, useThank };
