import { afterEach, beforeEach, test, expect, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import {
	buildSummary,
	historyUrl,
	undoEdit,
	useUndo
} from '/resources/ext.moderatorToolkit.reviewChanges/composables/useUndo.js';

const item = {
	title: 'TestTitle',
	user: 'TestUser',
	revid: 20,
	// eslint-disable-next-line camelcase
	old_revid: 19
};

let get;
let postWithEditToken;

// What jQuery promises do: a rejection carries several values, and `await`
// keeps the first only. A native rejection cannot stand in for it.
function jqueryRejection( code, data ) {
	return {
		then( resolve, reject ) {
			reject( code, data );
		}
	};
}

// What the API says of the summary messages, and of the user of the revision.
// By default the user is public.
function allMessages( { revisions = [ { user: 'TestUser' } ], ...rest } = {} ) {
	return {
		query: {
			allmessages: [
				{ name: 'undo-summary', content: 'Undid revision 20 by TestUser' },
				{ name: 'undo-summary-username-hidden', content: 'Undid revision 20 by a hidden user' },
				{ name: 'colon-separator', content: ': ' }
			],
			...( revisions ? { pages: [ { revisions } ] } : {} ),
			...rest
		}
	};
}

beforeEach( () => {
	get = vi.fn().mockResolvedValue( allMessages() );
	postWithEditToken = vi.fn().mockResolvedValue( { edit: { result: 'Success', newrevid: 21 } } );
	mw.Api.prototype.get = get;
	mw.Api.prototype.postWithEditToken = postWithEditToken;
	mw.config.set( 'wgContentLanguage', 'en' );
	mw.notify = vi.fn();
} );

afterEach( () => {
	delete mw.Api.prototype.get;
	delete mw.Api.prototype.postWithEditToken;
	vi.restoreAllMocks();
} );

test( 'undoes only the edit on show, in format version 2', async () => {
	const result = await undoEdit( item, '' );

	expect( result ).toEqual( { type: 'success', text: null } );
	expect( postWithEditToken ).toHaveBeenCalledWith( {
		action: 'edit',
		title: 'TestTitle',
		undo: 20,
		undoafter: 19,
		nocreate: true,
		summary: 'Undid revision 20 by TestUser',
		errorformat: 'plaintext',
		formatversion: 2
	} );
} );

test( 'gives the standard summary alone where the reader gave no reason', async () => {
	await undoEdit( item, '' );

	// No separator is left hanging.
	expect( postWithEditToken.mock.calls[ 0 ][ 0 ].summary ).toBe( 'Undid revision 20 by TestUser' );
} );

test( 'follows the standard summary with the reason', async () => {
	await undoEdit( item, 'Inaccurate' );

	expect( postWithEditToken.mock.calls[ 0 ][ 0 ].summary )
		.toBe( 'Undid revision 20 by TestUser: Inaccurate' );
} );

test( 'reads the summary in the language of the wiki, in format version 2', async () => {
	mw.config.set( 'wgContentLanguage', 'de' );

	await buildSummary( item, 'Reason' );

	expect( get ).toHaveBeenCalledWith( {
		action: 'query',
		meta: 'allmessages',
		ammessages: [ 'undo-summary', 'undo-summary-username-hidden', 'colon-separator' ],
		amargs: [ 20, 'TestUser' ],
		amlang: 'de',
		amenableparser: true,
		prop: 'revisions',
		revids: 20,
		rvprop: 'user',
		formatversion: 2
	} );
} );

test( 'a user that is public is named in the summary', async () => {
	expect( await buildSummary( item, 'Reason' ) ).toBe( 'Undid revision 20 by TestUser: Reason' );
} );

// The feed item can be stale, or hold a name that the reader may see but the
// public may not. Only the revision, read now, says if the name is public.
test.each( [
	[ 'is hidden, and the reader may see it', [ { user: 'TestUser', userhidden: true } ] ],
	[ 'is hidden, and the reader may not see it', [ { userhidden: true } ] ],
	[ 'has a page with no revision to read', [] ],
	[ 'has a revision that was not found', null ]
] )( 'a user that %s is not named in the summary', async ( _, revisions ) => {
	get.mockResolvedValue( revisions === null ?
		allMessages( { revisions: null, badrevids: { 20: { revid: 20 } } } ) :
		allMessages( { revisions } ) );

	const summary = await buildSummary( item, 'Reason' );

	expect( summary ).toBe( 'Undid revision 20 by a hidden user: Reason' );
	expect( summary ).not.toContain( 'TestUser' );
} );

test( 'an item without a user is not given a name', async () => {
	expect( await buildSummary( { ...item, user: '' }, '' ) ).toBe( 'Undid revision 20 by a hidden user' );
} );

test( 'an edit that was undone already is not a success', async () => {
	postWithEditToken.mockResolvedValue( { edit: { result: 'Success', nochange: true } } );

	expect( await undoEdit( item, '' ) ).toEqual( { type: 'already-undone', text: null } );
} );

test.each( [
	'undofailure',
	'nosuchrevid',
	'revwrongpage',
	'missingtitle'
] )( 'the %s error means the edit cannot be undone', async ( code ) => {
	postWithEditToken.mockReturnValue( jqueryRejection( code, { errors: [ { code, text: 'Unused' } ] } ) );

	expect( await undoEdit( item, '' ) ).toEqual( { type: 'cannot-undo', text: null } );
} );

test( 'any other error gives the words of the API', async () => {
	postWithEditToken.mockReturnValue( jqueryRejection( 'protectedpage', {
		errors: [ { code: 'protectedpage', text: 'This page is protected.' } ]
	} ) );

	expect( await undoEdit( item, '' ) ).toEqual( { type: 'error', text: 'This page is protected.' } );
} );

test( 'an error without words gives its code', async () => {
	postWithEditToken.mockReturnValue( jqueryRejection( 'http', {} ) );

	expect( await undoEdit( item, '' ) ).toEqual( { type: 'error', text: 'http' } );
} );

test( 'a refused edit that the API does not reject is an error', async () => {
	postWithEditToken.mockResolvedValue( { edit: { result: 'Failure', info: 'Blocked by a filter' } } );

	expect( await undoEdit( item, '' ) ).toEqual( { type: 'error', text: 'Blocked by a filter' } );
} );

test( 'a summary that fails to load is an error, and nothing is saved', async () => {
	get.mockReturnValue( jqueryRejection( 'http' ) );

	expect( await undoEdit( item, 'Reason' ) ).toEqual( { type: 'error', text: 'http' } );
	expect( postWithEditToken ).not.toHaveBeenCalled();
} );

test( 'a page creation cannot be undone, and nothing is sent', async () => {
	// eslint-disable-next-line camelcase
	const result = await undoEdit( { ...item, old_revid: null }, '' );

	expect( result ).toEqual( { type: 'cannot-undo', text: null } );
	expect( postWithEditToken ).not.toHaveBeenCalled();
} );

test( 'the history link is the history of the page', () => {
	expect( historyUrl( item ) ).toContain( 'action=history' );
	expect( historyUrl( item ) ).toContain( 'TestTitle' );
} );

// The state around the call.

function setup( initial = item ) {
	const current = ref( initial );

	return { current, undo: useUndo( current ) };
}

test( 'starts with nothing in the way', () => {
	const { undo } = setup();

	expect( undo.isConfirming.value ).toBe( false );
	expect( undo.isSubmitting.value ).toBe( false );
	expect( undo.notice.value ).toBe( null );
} );

test( 'Undo asks for a reason, and Cancel drops it', () => {
	const { undo } = setup();

	undo.start();
	expect( undo.isConfirming.value ).toBe( true );

	undo.reason.value = 'Typed';
	undo.cancel();

	expect( undo.isConfirming.value ).toBe( false );
	expect( undo.reason.value ).toBe( '' );
	expect( postWithEditToken ).not.toHaveBeenCalled();
} );

test( 'confirming saves the undo, and says so', async () => {
	const { undo } = setup();

	undo.start();
	undo.reason.value = '  Inaccurate  ';
	const pending = undo.confirm();

	expect( undo.isSubmitting.value ).toBe( true );
	await pending;

	expect( undo.isSubmitting.value ).toBe( false );
	expect( undo.isConfirming.value ).toBe( false );
	expect( undo.notice.value ).toEqual( { type: 'success', text: null } );
	expect( postWithEditToken.mock.calls[ 0 ][ 0 ].summary ).toBe( 'Undid revision 20 by TestUser: Inaccurate' );
} );

test( 'does not send a second undo while one is on its way', async () => {
	const { undo } = setup();

	const first = undo.confirm();
	await undo.confirm();
	await first;

	expect( postWithEditToken ).toHaveBeenCalledOnce();
} );

test( 'an edit that was undone answers at once when Undo is pressed again', async () => {
	const { undo } = setup();

	await undo.confirm();
	undo.dismissNotice();
	undo.start();

	expect( undo.isConfirming.value ).toBe( false );
	expect( undo.notice.value ).toEqual( { type: 'already-undone', text: null } );
	expect( postWithEditToken ).toHaveBeenCalledOnce();
} );

test( 'an edit that another user undid is found out by the API', async () => {
	postWithEditToken.mockResolvedValue( { edit: { result: 'Success', nochange: true } } );
	const { undo } = setup();

	undo.start();
	await undo.confirm();

	expect( undo.notice.value.type ).toBe( 'already-undone' );
} );

test( 'a failed undo can be tried again', async () => {
	postWithEditToken.mockReturnValueOnce( jqueryRejection( 'ratelimited', {
		errors: [ { code: 'ratelimited', text: 'Slow down.' } ]
	} ) );
	const { undo } = setup();

	await undo.confirm();
	expect( undo.notice.value ).toEqual( { type: 'error', text: 'Slow down.' } );

	undo.start();
	expect( undo.isConfirming.value ).toBe( true );
	expect( undo.notice.value ).toBe( null );
} );

test( 'the next edit starts clean', async () => {
	const { current, undo } = setup();

	undo.start();
	undo.reason.value = 'Typed';
	await undo.confirm();
	undo.start();
	// eslint-disable-next-line camelcase
	current.value = { ...item, revid: 30, old_revid: 29 };
	await nextTick();

	expect( undo.isConfirming.value ).toBe( false );
	expect( undo.reason.value ).toBe( '' );
	expect( undo.notice.value ).toBe( null );
} );

test( 'an undo that lands after the reader moved on shows no notice, but is told of', async () => {
	let finish;
	postWithEditToken.mockReturnValue( new Promise( ( resolve ) => {
		finish = resolve;
	} ) );
	const { current, undo } = setup();

	const pending = undo.confirm();
	// eslint-disable-next-line camelcase
	current.value = { ...item, revid: 30, old_revid: 29 };
	await nextTick();
	finish( { edit: { result: 'Success' } } );
	await pending;
	await flushPromises();

	expect( undo.notice.value ).toBe( null );
	expect( mw.notify ).toHaveBeenCalledOnce();
} );

// The reader moves to the next edit while the undo is on its way, then it ends
// as the given response says.
async function undoThenMoveOn( response ) {
	let finish;
	postWithEditToken.mockReturnValue( new Promise( ( resolve, reject ) => {
		finish = { resolve, reject };
	} ) );
	const { current, undo } = setup();

	const pending = undo.confirm();
	// eslint-disable-next-line camelcase
	current.value = { ...item, revid: 30, old_revid: 29 };
	await nextTick();
	response( finish );
	await pending;
	await flushPromises();

	return undo;
}

test( 'an edit that was undone already is not told of, after the reader moved on', async () => {
	const undo = await undoThenMoveOn( ( finish ) => finish.resolve( { edit: { result: 'Success', nochange: true } } ) );

	expect( undo.notice.value ).toBe( null );
	expect( mw.notify ).not.toHaveBeenCalled();
} );

test( 'an error is told of as an error, after the reader moved on', async () => {
	const undo = await undoThenMoveOn( ( finish ) => finish.resolve( { edit: { result: 'Failure', info: 'Blocked' } } ) );

	expect( undo.notice.value ).toBe( null );
	expect( mw.notify ).toHaveBeenCalledOnce();
	expect( mw.notify.mock.calls[ 0 ][ 0 ] ).toContain( 'moderator-toolkit-review-changes-undo-error' );
	expect( mw.notify.mock.calls[ 0 ][ 1 ] ).toEqual( { type: 'error' } );
} );

test( 'an edit that cannot be undone is told of as an error, after the reader moved on', async () => {
	const message = vi.spyOn( mw, 'message' ).mockReturnValue( { parseDom: () => 'The message, parsed' } );

	await undoThenMoveOn( ( finish ) => finish.reject( 'undofailure', {} ) );

	// The link is the history of the edit that was undone, not of the edit on show.
	expect( message ).toHaveBeenCalledWith(
		'moderator-toolkit-review-changes-undo-cannot-undo',
		expect.stringContaining( 'TestTitle' )
	);
	expect( mw.notify ).toHaveBeenCalledWith( 'The message, parsed', { type: 'error' } );
} );

test( 'Cancel leaves the reason alone while the undo is on its way', async () => {
	let finish;
	postWithEditToken.mockReturnValue( new Promise( ( resolve ) => {
		finish = resolve;
	} ) );
	const { undo } = setup();

	undo.start();
	undo.reason.value = 'Typed';
	const pending = undo.confirm();
	undo.cancel();

	expect( undo.isConfirming.value ).toBe( true );
	expect( undo.reason.value ).toBe( 'Typed' );

	finish( { edit: { result: 'Success' } } );
	await pending;
} );
