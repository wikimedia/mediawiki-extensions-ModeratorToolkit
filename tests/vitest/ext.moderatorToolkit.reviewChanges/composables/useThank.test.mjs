import { afterEach, beforeEach, test, expect, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import { flushPromises } from '@vue/test-utils';
import {
	canThank,
	thankEdit,
	useThank
} from '/resources/ext.moderatorToolkit.reviewChanges/composables/useThank.js';
import { useFooterPanel } from '/resources/ext.moderatorToolkit.reviewChanges/composables/useFooterPanel.js';

const CONFIRMED = 'moderatortoolkit-reviewchanges-thanks-confirmed';

const item = {
	title: 'TestTitle',
	user: 'OtherUser',
	revid: 20,
	bot: false
};

let postWithToken;
let saveOption;
let cookie;

// What jQuery promises do: a rejection carries several values.
function jqueryRejection( code, data ) {
	return {
		then( resolve, reject ) {
			reject( code, data );
		}
	};
}

function setConfig( config = { confirmationRequired: true, sendToBots: false } ) {
	mw.config.set( 'wgModeratorToolkitReviewChangesThanks', config );
}

beforeEach( () => {
	postWithToken = vi.fn().mockResolvedValue( { result: { success: 1, recipient: 'OtherUser' } } );
	saveOption = vi.fn().mockResolvedValue( {} );
	mw.Api.prototype.postWithToken = postWithToken;
	mw.Api.prototype.saveOption = saveOption;
	cookie = { contains: vi.fn().mockReturnValue( false ), push: vi.fn() };
	mw.thanks = { thanked: cookie };
	mw.loader.using = vi.fn().mockResolvedValue( undefined );
	mw.util.isIPAddress = vi.fn().mockReturnValue( false );
	mw.notify = vi.fn();
	mw.config.set( 'wgUserName', 'Reviewer' );
	mw.user.options.set( CONFIRMED, null );
	setConfig();
} );

afterEach( () => {
	delete mw.Api.prototype.postWithToken;
	delete mw.Api.prototype.saveOption;
	delete mw.thanks;
	mw.config.set( 'wgModeratorToolkitReviewChangesThanks', null );
	vi.restoreAllMocks();
} );

// Whether the button is offered.

test( 'is offered for another named editor', () => {
	expect( canThank( item ) ).toBe( true );
} );

test( 'is not offered where Thanks is not installed', () => {
	mw.config.set( 'wgModeratorToolkitReviewChangesThanks', null );

	expect( canThank( item ) ).toBe( false );
} );

test( 'is not offered for the reviewer\'s own edit', () => {
	expect( canThank( { ...item, user: 'Reviewer' } ) ).toBe( false );
} );

test( 'is not offered for an edit with no editor to name', () => {
	expect( canThank( { ...item, user: '' } ) ).toBe( false );
	expect( canThank( null ) ).toBe( false );
} );

test( 'is not offered for an IP address', () => {
	mw.util.isIPAddress.mockReturnValue( true );

	expect( canThank( { ...item, user: '192.0.2.1' } ) ).toBe( false );
} );

test( 'is offered for a temporary account, as on the diff page', () => {
	expect( canThank( { ...item, user: '~2026-1' } ) ).toBe( true );
} );

test( 'is not offered to a reviewer with no named account', () => {
	vi.spyOn( mw.user, 'isNamed' ).mockReturnValue( false );

	expect( canThank( item ) ).toBe( false );
} );

test( 'is not offered for a bot, unless the wiki thanks bots', () => {
	expect( canThank( { ...item, bot: true } ) ).toBe( false );

	setConfig( { confirmationRequired: true, sendToBots: true } );
	expect( canThank( { ...item, bot: true } ) ).toBe( true );
} );

// The request.

test( 'thanks for the revision, from the preview', async () => {
	const result = await thankEdit( item );

	expect( result ).toEqual( { type: 'thanked', text: 'OtherUser' } );
	expect( postWithToken ).toHaveBeenCalledWith( 'csrf', {
		action: 'thank',
		rev: 20,
		source: 'review-changes',
		errorformat: 'plaintext',
		formatversion: 2
	} );
} );

test( 'gives the words of the API where the thanks fails', async () => {
	postWithToken.mockReturnValue( jqueryRejection( 'ratelimited', {
		errors: [ { code: 'ratelimited', text: 'Slow down.' } ]
	} ) );

	expect( await thankEdit( item ) ).toEqual( { type: 'thank-error', text: 'Slow down.' } );
} );

test( 'gives the code where the API gave no words', async () => {
	postWithToken.mockReturnValue( jqueryRejection( 'http', {} ) );

	expect( await thankEdit( item ) ).toEqual( { type: 'thank-error', text: 'http' } );
} );

test( 'a response without a success is an error', async () => {
	postWithToken.mockResolvedValue( {} );

	expect( await thankEdit( item ) ).toEqual( { type: 'thank-error', text: null } );
} );

// The composable.

function setup( initial = item ) {
	const current = ref( initial );
	const footer = useFooterPanel( current );
	return { current, footer, thank: useThank( current, footer ) };
}

test( 'the first thanks asks to be confirmed, and Cancel drops it', () => {
	const { footer, thank } = setup();

	thank.start();

	expect( footer.panel.value ).toBe( 'thank' );
	expect( postWithToken ).not.toHaveBeenCalled();

	thank.cancel();

	expect( footer.panel.value ).toBeNull();
} );

test( 'confirming sends the thanks, says so, and keeps that it was confirmed', async () => {
	const { footer, thank } = setup();

	thank.start();
	await thank.confirm();
	await flushPromises();

	expect( postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( footer.panel.value ).toBeNull();
	expect( footer.notice.value ).toEqual( { type: 'thanked', text: 'OtherUser' } );
	expect( saveOption ).toHaveBeenCalledWith( CONFIRMED, '1' );
	expect( cookie.push ).toHaveBeenCalledWith( '20' );
} );

test( 'once confirmed, a thanks goes out at once', async () => {
	mw.user.options.set( CONFIRMED, '1' );
	const { footer, thank } = setup();

	thank.start();
	await flushPromises();

	expect( postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( footer.panel.value ).toBeNull();
	expect( footer.notice.value.type ).toBe( 'thanked' );
	expect( saveOption ).not.toHaveBeenCalled();
} );

test( 'a wiki that needs no confirmation gets none', async () => {
	setConfig( { confirmationRequired: false, sendToBots: false } );
	const { footer, thank } = setup();

	thank.start();
	await flushPromises();

	expect( postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( footer.notice.value.type ).toBe( 'thanked' );
	// Nothing was confirmed, so nothing is kept.
	expect( saveOption ).not.toHaveBeenCalled();
} );

test( 'an edit that was thanked answers at once, with no request', async () => {
	mw.user.options.set( CONFIRMED, '1' );
	const { footer, thank } = setup();

	thank.start();
	await flushPromises();
	postWithToken.mockClear();
	thank.start();

	expect( postWithToken ).not.toHaveBeenCalled();
	expect( footer.notice.value ).toEqual( { type: 'already-thanked', text: 'OtherUser' } );
} );

test( 'an edit that the cookie holds as thanked is not thanked again', () => {
	cookie.contains.mockImplementation( ( id ) => id === '20' );
	const { footer, thank } = setup();

	// The module has loaded by the time the reader presses the button.
	return flushPromises().then( () => {
		thank.start();

		expect( cookie.contains ).toHaveBeenCalledWith( '20' );
		expect( postWithToken ).not.toHaveBeenCalled();
		expect( footer.panel.value ).toBeNull();
		expect( footer.notice.value.type ).toBe( 'already-thanked' );
	} );
} );

test( 'does not send a second thanks while one is on its way', async () => {
	mw.user.options.set( CONFIRMED, '1' );
	let settle;
	postWithToken.mockReturnValue( new Promise( ( resolve ) => {
		settle = resolve;
	} ) );
	const { thank } = setup();

	thank.start();
	thank.start();
	await nextTick();

	expect( postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( thank.isSending.value ).toBe( true );

	settle( { result: { success: 1, recipient: 'OtherUser' } } );
	await flushPromises();

	expect( thank.isSending.value ).toBe( false );
} );

test( 'a failed thanks can be tried again, and is not kept as sent', async () => {
	mw.user.options.set( CONFIRMED, '1' );
	postWithToken.mockReturnValueOnce( jqueryRejection( 'ratelimited', {
		errors: [ { text: 'Slow down.' } ]
	} ) );
	const { footer, thank } = setup();

	thank.start();
	await flushPromises();

	expect( footer.notice.value ).toEqual( { type: 'thank-error', text: 'Slow down.' } );
	expect( cookie.push ).not.toHaveBeenCalled();

	thank.start();
	await flushPromises();

	expect( postWithToken ).toHaveBeenCalledTimes( 2 );
	expect( footer.notice.value.type ).toBe( 'thanked' );
} );

test( 'a failure to keep the confirmation does not fail the thanks', async () => {
	saveOption.mockRejectedValue( 'http' );
	const { footer, thank } = setup();

	thank.start();
	await thank.confirm();
	await flushPromises();

	expect( footer.notice.value.type ).toBe( 'thanked' );
} );

test( 'the next edit starts clean', async () => {
	const { current, footer, thank } = setup();

	thank.start();
	expect( footer.panel.value ).toBe( 'thank' );

	current.value = { ...item, revid: 21 };
	await nextTick();

	expect( footer.panel.value ).toBeNull();
	expect( footer.notice.value ).toBeNull();
} );

test( 'a thanks that lands after the reader moved on shows no notice, but is told of', async () => {
	let settle;
	postWithToken.mockReturnValue( new Promise( ( resolve ) => {
		settle = resolve;
	} ) );
	const { current, footer, thank } = setup();

	thank.start();
	thank.confirm();
	current.value = { ...item, revid: 21 };
	await nextTick();
	settle( { result: { success: 1, recipient: 'OtherUser' } } );
	await flushPromises();

	expect( footer.notice.value ).toBeNull();
	expect( mw.notify ).toHaveBeenCalledWith( expect.any( String ), { type: 'success' } );
} );

test( 'a thanks that fails after the reader moved on is told of as an error', async () => {
	let settle;
	postWithToken.mockReturnValue( new Promise( ( resolve ) => {
		settle = resolve;
	} ) );
	const { current, footer, thank } = setup();

	thank.start();
	thank.confirm();
	current.value = { ...item, revid: 21 };
	await nextTick();
	settle( { result: { success: 0 } } );
	await flushPromises();

	expect( footer.notice.value ).toBeNull();
	expect( mw.notify ).toHaveBeenCalledWith( expect.any( String ), { type: 'error' } );
} );

test( 'Cancel does nothing while the thanks is on its way', async () => {
	let settle;
	postWithToken.mockReturnValue( new Promise( ( resolve ) => {
		settle = resolve;
	} ) );
	const { footer, thank } = setup();

	thank.start();
	thank.confirm();
	thank.cancel();

	expect( footer.panel.value ).toBe( 'thank' );

	settle( { result: { success: 1, recipient: 'TestUser' } } );
	await flushPromises();

	expect( footer.panel.value ).toBeNull();
	expect( footer.notice.value.type ).toBe( 'thanked' );
} );

test( 'Thank and Undo share one panel', () => {
	const { footer, thank } = setup();

	footer.panel.value = 'undo';
	thank.start();

	expect( footer.panel.value ).toBe( 'thank' );
} );
