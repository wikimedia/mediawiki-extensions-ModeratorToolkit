/**
 * @file composables/useUndo.js
 *
 * Undo for the edit on show in the diff preview.
 *
 * The undo goes through action=edit. The feed is not reloaded afterwards: the
 * feed leaves out reverted edits, and the preview closes when its edit leaves
 * the feed. The reader stays on the edit they undid until they step away.
 */

const { computed, ref, watch } = require( 'vue' );
const { useFooterPanel } = require( './useFooterPanel.js' );

// API errors that mean no undo can be made of this edit as it stands.
const CANNOT_UNDO_CODES = [
	'undofailure',
	'nosuchrevid',
	'revwrongpage',
	'missingtitle'
];

/**
 * The summary for an undo.
 *
 * This follows EditPage::generateUndoEditSummary() in core. Look there when
 * core changes. It leaves out the variants for anonymous users (only used where
 * $wgDisableAnonTalk is set) and for imported revisions.
 *
 * The API writes its own summary only where it has been sent none, and then it
 * gives a hidden user an empty link. The API also has no way to add a reason to
 * it. Thus the summary is built here for each undo: the standard text, then,
 * where there is a reason, a separator and the reason.
 *
 * The messages come from the API and not from this module, because core uses
 * the content language of the wiki for them. This module gives the language of
 * the reader.
 *
 * @param {Object} item A feed item.
 * @param {string} reason May be empty.
 * @return {Promise<string>}
 */
async function buildSummary( item, reason ) {
	const response = await new mw.Api().get( {
		action: 'query',
		meta: 'allmessages',
		ammessages: [ 'undo-summary', 'undo-summary-username-hidden', 'colon-separator' ],
		// The name goes to the message that is not used for a hidden user.
		// This request is not saved.
		amargs: [ item.revid, item.user || '' ],
		amlang: mw.config.get( 'wgContentLanguage' ),
		amenableparser: true,
		// Whether the user is hidden is read now. The feed item may be stale,
		// and may hold a name that was hidden after the feed loaded.
		prop: 'revisions',
		revids: item.revid,
		rvprop: 'user',
		// Format version 1 puts a message's text under '*', and sends a true
		// flag, such as nochange below, as an empty string.
		formatversion: 2
	} );

	const messages = {};
	for ( const message of response.query.allmessages ) {
		messages[ message.name ] = message.content;
	}

	// The summary names the user only where the revision shows that the name is
	// public. Where it shows nothing, the name is kept out.
	const revision = response.query.pages &&
		response.query.pages[ 0 ] &&
		response.query.pages[ 0 ].revisions &&
		response.query.pages[ 0 ].revisions[ 0 ];
	const isUserPublic = !!( item.user && revision && revision.user && !revision.userhidden );
	const summary = messages[ isUserPublic ? 'undo-summary' : 'undo-summary-username-hidden' ];

	return reason ? summary + messages[ 'colon-separator' ] + reason : summary;
}

/**
 * @param {Object} item A feed item.
 * @return {string} The URL of the history of the page the edit is on.
 */
function historyUrl( item ) {
	return new mw.Title( item.title ).getUrl( { action: 'history' } );
}

/**
 * Undo one edit.
 *
 * @param {Object} item A feed item.
 * @param {string} reason The reason from the reader. May be empty.
 * @return {Promise<{type: string, text: ?string}>} How it went. The type is
 *   `success`, `already-undone`, `cannot-undo` or `error`. The text is the
 *   reason of an `error`, where the API gave one.
 */
async function undoEdit( item, reason ) {
	// A page creation has no edit before it to go back to.
	if ( item.old_revid === null || item.old_revid === undefined ) {
		return { type: 'cannot-undo', text: null };
	}

	const params = {
		action: 'edit',
		title: item.title,
		undo: item.revid,
		// Sent although the API can find it, so the undo is of this edit only.
		undoafter: item.old_revid,
		nocreate: true,
		errorformat: 'plaintext',
		formatversion: 2
	};

	let response;
	try {
		params.summary = await buildSummary( item, reason );
		response = await postEdit( params );
	} catch ( failure ) {
		return describeFailure( failure );
	}

	const edit = response.edit || {};

	// An edit that was undone already changes nothing. The API calls it a
	// success, but it saved no edit.
	if ( edit.nochange ) {
		return { type: 'already-undone', text: null };
	}

	if ( edit.result !== 'Success' ) {
		return { type: 'error', text: edit.info || edit.code || null };
	}

	return { type: 'success', text: null };
}

/**
 * Save the edit. A jQuery promise gives an `await` only the first value it
 * rejects with, thus the API response would be lost. This keeps both.
 *
 * @param {Object} params
 * @return {Promise<Object>} Rejects with `{ code, data }`.
 */
function postEdit( params ) {
	return new Promise( ( resolve, reject ) => {
		new mw.Api().postWithEditToken( params ).then(
			resolve,
			( code, data ) => reject( { code, data } )
		);
	} );
}

/**
 * @param {{code: ?string, data: ?Object}|string} failure What the save rejected
 *   with, or the code the summary request rejected with.
 * @return {{type: string, text: ?string}}
 */
function describeFailure( failure ) {
	const { code, data } = typeof failure === 'string' ? { code: failure } : failure;

	if ( CANNOT_UNDO_CODES.includes( code ) ) {
		return { type: 'cannot-undo', text: null };
	}

	const errors = data && data.errors;
	const text = errors && errors[ 0 ] && errors[ 0 ].text;

	return { type: 'error', text: text || ( typeof code === 'string' ? code : null ) };
}

/**
 * Say how an undo went, where the edit is no longer on show. A failure must
 * not pass unseen: the reader could think the edit was undone. An edit that
 * was undone already is not a failure.
 *
 * @param {Object} target The feed item that was undone.
 * @param {{type: string, text: ?string}} result
 */
function notifyAway( target, result ) {
	switch ( result.type ) {
		case 'success':
			mw.notify( mw.msg( 'moderator-toolkit-review-changes-undo-success' ), { type: 'success' } );
			break;
		case 'cannot-undo':
			mw.notify(
				mw.message(
					'moderator-toolkit-review-changes-undo-cannot-undo',
					historyUrl( target )
				).parseDom(),
				{ type: 'error' }
			);
			break;
		case 'error':
			mw.notify(
				mw.msg( 'moderator-toolkit-review-changes-undo-error', result.text || '' ),
				{ type: 'error' }
			);
			break;
	}
}

/**
 * The undo of the edit on show.
 *
 * @param {import('vue').Ref<?Object>} item The feed item on show.
 * @param {Object} [footer] The footer state, to share with Thank.
 * @return {Object} The undo state and its controls.
 */
function useUndo( item, footer = useFooterPanel( item ) ) {
	// Whether the reader is writing a reason, in place of the footer.
	const isConfirming = computed( () => footer.panel.value === 'undo' );
	const isSubmitting = ref( false );
	const reason = ref( '' );
	// What happened to the last action: `{ type, text }`, or null.
	const notice = footer.notice;
	// Revisions that this reader has undone. Pressing Undo again on one of
	// them need not ask for a reason first, to be told it is undone.
	const undoneIds = new Set();

	// A reason is not the next edit's.
	watch( () => item.value && item.value.revid, () => {
		reason.value = '';
	} );

	function start() {
		if ( item.value && undoneIds.has( item.value.revid ) ) {
			notice.value = { type: 'already-undone', text: null };
			return;
		}

		notice.value = null;
		footer.panel.value = 'undo';
	}

	function cancel() {
		// The undo is on its way, and its result must be seen.
		if ( isSubmitting.value ) {
			return;
		}

		if ( isConfirming.value ) {
			footer.panel.value = null;
		}
		reason.value = '';
	}

	/**
	 * Undo the edit on show.
	 *
	 * @return {Promise<void>}
	 */
	async function confirm() {
		if ( isSubmitting.value || !item.value ) {
			return;
		}

		const target = item.value;
		isSubmitting.value = true;

		let result;
		try {
			result = await undoEdit( target, reason.value.trim() );
		} finally {
			isSubmitting.value = false;
		}

		if ( result.type === 'success' || result.type === 'already-undone' ) {
			undoneIds.add( target.revid );
		}

		// The reader moved on while the undo was on its way. Say how it went,
		// but not on the edit now on show.
		if ( !item.value || item.value.revid !== target.revid ) {
			notifyAway( target, result );
			return;
		}

		footer.panel.value = null;
		reason.value = '';
		notice.value = result;
	}

	function dismissNotice() {
		notice.value = null;
	}

	return {
		cancel,
		confirm,
		dismissNotice,
		isConfirming,
		isSubmitting,
		notice,
		reason,
		start
	};
}

module.exports = { buildSummary, historyUrl, undoEdit, useUndo };
