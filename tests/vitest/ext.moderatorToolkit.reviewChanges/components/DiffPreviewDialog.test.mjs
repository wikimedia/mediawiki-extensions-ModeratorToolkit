import { vi, afterEach, beforeEach, test, expect } from 'vitest';
import { mount, enableAutoUnmount, flushPromises } from '@vue/test-utils';
import { computed, nextTick, reactive, ref } from 'vue';

// The dialog reads its position in the queue, and never sets it except by
// calling one of these.
const preview = {
	atEnd: ref( false ),
	close: vi.fn(),
	currentItem: ref( null ),
	hasPrevious: computed( () => true ),
	isAdvancing: ref( false ),
	isOpen: computed( () => preview.currentItem.value !== null ),
	next: vi.fn(),
	open: vi.fn(),
	previous: vi.fn(),
	visitedIds: reactive( new Set() )
};

vi.mock( '/resources/ext.moderatorToolkit.reviewChanges/composables/useDiffPreview.js', () => ( {
	useDiffPreview: () => preview
} ) );

vi.mock( '/resources/ext.moderatorToolkit.reviewChanges/components/DiffBody.vue', () => ( {
	default: { name: 'DiffBody', props: [ 'item' ], template: '<div class="stub-diff-body"></div>' }
} ) );

import DiffPreviewDialog from '/resources/ext.moderatorToolkit.reviewChanges/components/DiffPreviewDialog.vue';

const item = {
	id: 'recentchanges-20',
	title: 'TestTitle',
	user: 'TestUser',
	revid: 20,
	// eslint-disable-next-line camelcase
	old_revid: 19,
	oldlen: 0,
	newlen: 0,
	parsedcomment: 'A <b>bold</b> summary',
	timestamp: new Date( 2026, 1, 1, 3, 0 ).toISOString(),
	oresscores: {},
	feedorigin: 'recentchanges'
};

const TITLE = '.moderator-toolkit-review-changes__preview__title';

// The dialog teleports to the body, so each one has to come back out again.
enableAutoUnmount( afterEach );

function mountDialog() {
	return mount( DiffPreviewDialog, { attachTo: document.body } );
}

beforeEach( () => {
	// The heading and the label of the dialog are checked against this text,
	// rather than against the ⧼key⧽ stand-in.
	mw.messages.set( 'moderator-toolkit-review-changes-preview-title', 'Difference: $1' );
	preview.currentItem.value = item;
	preview.atEnd.value = false;
	preview.isAdvancing.value = false;
	preview.close.mockReset();
	preview.next.mockReset();
	preview.previous.mockReset();
	mw.config.set( 'wgModeratorToolkitReviewChangesHighRevertRiskThreshold', null );
} );

test( 'shows the edit and the metadata that goes with it', () => {
	const wrapper = mountDialog();

	// The page title is in the heading, as the parameter of its message, which
	// the test stand-in does not substitute. See the heading tests below.
	expect( wrapper.text() ).toContain( 'TestUser' );
	// The summary is rendered as text, as it is on the card.
	expect( wrapper.text() ).toContain( 'A bold summary' );
	expect( wrapper.find( '.stub-diff-body' ).exists() ).toBe( true );
} );

test( 'shows nothing while no edit is open', () => {
	preview.currentItem.value = null;

	expect( mountDialog().find( '.stub-diff-body' ).exists() ).toBe( false );
} );

test( 'Next and Previous hand the step to the queue', async () => {
	const wrapper = mountDialog();
	const buttons = wrapper.findAll( '.moderator-toolkit-review-changes__preview__nav button' );

	await buttons[ 0 ].trigger( 'click' );
	await buttons[ 1 ].trigger( 'click' );

	expect( preview.previous ).toHaveBeenCalledOnce();
	expect( preview.next ).toHaveBeenCalledOnce();
} );

test( 'a progress bar stands in for Next while a further page loads', async () => {
	preview.isAdvancing.value = true;
	const wrapper = mountDialog();
	await nextTick();

	expect( wrapper.find( '.moderator-toolkit-review-changes__preview__nav .cdx-progress-bar' ).exists() )
		.toBe( true );
} );

test( 'keeps the diff when Next runs out, and stops Next', async () => {
	preview.atEnd.value = true;
	const wrapper = mountDialog();
	await nextTick();

	// The reader stays on the edit they were reading.
	expect( wrapper.find( '.stub-diff-body' ).exists() ).toBe( true );
	expect( wrapper.text() )
		.toContain( '⧼moderator-toolkit-review-changes-preview-end-title⧽' );

	const next = wrapper.findAll( '.moderator-toolkit-review-changes__preview__nav button' )[ 1 ];
	expect( next.attributes( 'disabled' ) ).toBeDefined();
} );

test( 'says so in a message the reader can dismiss, and offers a way out', async () => {
	preview.atEnd.value = true;
	const wrapper = mountDialog();
	await nextTick();

	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( 'success' );
	expect( message.props( 'allowUserDismiss' ) ).toBe( true );

	// The canonical title makes the link, so the message holds its text; the
	// button is built here because it closes the dialog rather than navigating.
	const [ recentChanges, home ] = wrapper.vm.endBodyMessage.parameters;
	expect( recentChanges ).toBe( 'Special:RecentChanges' );
	expect( home.tagName ).toBe( 'BUTTON' );
	expect( home.className )
		.toBe( 'moderator-toolkit-review-changes__preview__end__close' );
} );

test( 'shows no message until Next has run out', () => {
	expect( mountDialog().findComponent( { name: 'CdxMessage' } ).exists() ).toBe( false );
} );

test( 'the end message button closes the dialog', async () => {
	preview.atEnd.value = true;
	const wrapper = mountDialog();
	await nextTick();

	// The directive renders the message with innerHTML, so the button carries
	// no listener and the click is caught on the message instead.
	const button = document.createElement( 'button' );
	button.className = 'moderator-toolkit-review-changes__preview__end__close';
	wrapper.get( '.moderator-toolkit-review-changes__preview__end' )
		.element.appendChild( button );
	button.click();

	expect( preview.close ).toHaveBeenCalledOnce();
} );

test( 'closing the dialog closes the preview', async () => {
	const wrapper = mountDialog();

	await wrapper.findComponent( { name: 'CdxDialog' } ).vm.$emit( 'update:open', false );

	expect( preview.close ).toHaveBeenCalledOnce();
} );

test( 'flags the edit the same way the card does', async () => {
	mw.config.set( 'wgModeratorToolkitReviewChangesHighRevertRiskThreshold', {
		model: 'revertrisk', class: 'true', min: 0.8
	} );
	preview.currentItem.value = Object.assign( {}, item, {
		oresscores: { revertrisk: { true: 0.9 } },
		newlen: 3000
	} );

	const wrapper = mountDialog();
	await nextTick();

	expect( wrapper.text() )
		.toContain( '⧼moderator-toolkit-review-changes-high-revert-risk-label⧽' );
	expect( wrapper.text() )
		.toContain( '⧼moderator-toolkit-review-changes-major-changes-label⧽' );
} );

test( 'puts the flags in the header, above the title', async () => {
	preview.currentItem.value = Object.assign( {}, item, { newlen: 3000 } );

	const wrapper = mountDialog();
	await nextTick();

	const titleGroup = wrapper.get( '.cdx-dialog__header__title-group' );
	expect( titleGroup.element.firstElementChild.classList )
		.toContain( 'moderator-toolkit-review-changes__preview__flags' );
	expect( titleGroup.element.lastElementChild.matches( TITLE ) ).toBe( true );
} );

const CLAMPED = '.moderator-toolkit-review-changes__preview__summary__text--clamped';
const ACCORDION = '.moderator-toolkit-review-changes__preview__summary__accordion';

// jsdom lays nothing out, so the overflow the clamp would create is staged on
// the element the dialog measures, and the dialog is moved on to a new edit so
// it measures again.
async function withOverflowingSummary( wrapper ) {
	const summary = wrapper.get( CLAMPED );
	Object.defineProperty( summary.element, 'scrollHeight', { value: 100, configurable: true } );
	Object.defineProperty( summary.element, 'clientHeight', { value: 40, configurable: true } );

	preview.currentItem.value = Object.assign( {}, item, { revid: 21 } );
	// One tick renders the new edit, the next measures it, the third shows
	// the disclosure that measurement asked for.
	await nextTick();
	await nextTick();
	await nextTick();
}

test( 'leaves a summary that fits in its two lines as plain text', async () => {
	const wrapper = mountDialog();
	await nextTick();

	expect( wrapper.find( ACCORDION ).exists() ).toBe( false );
	expect( wrapper.find( CLAMPED ).exists() ).toBe( true );
} );

test( 'puts a summary too long for its two lines in a disclosure', async () => {
	const wrapper = mountDialog();
	await nextTick();

	await withOverflowingSummary( wrapper );

	const accordion = wrapper.get( ACCORDION );
	// The summary is the disclosure's own label, so it carries no other one.
	expect( accordion.text() ).toContain( 'A bold summary' );
	expect( accordion.find( CLAMPED ).exists() ).toBe( true );
} );

test( 'unclamps the summary once the disclosure opens', async () => {
	const wrapper = mountDialog();
	await nextTick();

	await withOverflowingSummary( wrapper );

	await wrapper.getComponent( { name: 'CdxAccordion' } ).vm.$emit( 'toggle', true );
	await nextTick();

	expect( wrapper.find( CLAMPED ).exists() ).toBe( false );

	await wrapper.getComponent( { name: 'CdxAccordion' } ).vm.$emit( 'toggle', false );
	await nextTick();

	expect( wrapper.find( CLAMPED ).exists() ).toBe( true );
} );

test( 'measures each edit again, so a short summary loses the disclosure', async () => {
	const wrapper = mountDialog();
	await nextTick();

	await withOverflowingSummary( wrapper );
	expect( wrapper.find( ACCORDION ).exists() ).toBe( true );

	preview.currentItem.value = Object.assign( {}, item, { revid: 22 } );
	await nextTick();
	await nextTick();
	await nextTick();

	expect( wrapper.find( ACCORDION ).exists() ).toBe( false );
} );

test( 'sets the stand-in for a missing summary apart from a real one', async () => {
	const MISSING = 'moderator-toolkit-review-changes__preview__summary__text--missing';

	expect( mountDialog().find( '.' + MISSING ).exists() ).toBe( false );

	preview.currentItem.value = Object.assign( {}, item, { parsedcomment: '' } );
	const wrapper = mountDialog();

	expect( wrapper.get( '.' + MISSING ).text() )
		.toBe( '⧼moderator-toolkit-review-changes-list-card-no-comment-message⧽' );
} );

const TITLE_MESSAGE = 'moderator-toolkit-review-changes-preview-title';

test( 'heads the dialog with the page it is a difference of', () => {
	const msg = vi.spyOn( mw, 'msg' );
	const wrapper = mountDialog();

	expect( msg ).toHaveBeenCalledWith( TITLE_MESSAGE, 'TestTitle' );
	// The stand-in mw.msg() substitutes no parameter, so only the fixed half
	// shows here.
	expect( wrapper.get( TITLE ).text() ).toContain( 'Difference' );
	msg.mockRestore();
} );

test( 'gives the heading no link to the page', () => {
	expect( mountDialog().get( TITLE ).find( 'a' ).exists() ).toBe( false );
} );

test( 'labels the dialog itself, which carries no heading element of its own', () => {
	// Codex labels a dialog from the title prop once a header slot replaces its
	// own header, so the prop has to stay. Not an exact match: mw.msg()
	// substitutes the page title for real, but the test stand-in does not.
	expect( mountDialog().get( '.cdx-dialog' ).attributes( 'aria-label' ) )
		.toContain( 'Difference' );
} );

test( 'keeps the heading on the edit it shows once Next has run out', async () => {
	preview.atEnd.value = true;
	const wrapper = mountDialog();
	await nextTick();

	expect( wrapper.get( TITLE ).text() ).toContain( 'Difference' );
} );

test( 'the close button it rebuilds closes the preview', async () => {
	const wrapper = mountDialog();

	await wrapper.get( '.cdx-dialog__header__close-button' ).trigger( 'click' );

	expect( preview.close ).toHaveBeenCalledOnce();
} );

test( 'shows the editor and the full time the edit was made', () => {
	const meta = mountDialog().get( '.moderator-toolkit-review-changes__preview__meta' );

	expect( meta.get( '.moderator-toolkit-review-changes__preview__meta__user' ).text() )
		.toBe( 'TestUser' );
	// The full timestamp, not the relative time the card shows.
	expect( meta.get( '.moderator-toolkit-review-changes__preview__meta__time' ).text() )
		.toBe( '3:00 AM, 01, February 2026' );
} );

test( 'steps through the queue with icon buttons that name themselves', () => {
	const buttons = mountDialog()
		.findAll( '.moderator-toolkit-review-changes__preview__nav button' );

	// No visible text, so each one carries its name for a screen reader.
	expect( buttons[ 0 ].text() ).toBe( '' );
	expect( buttons[ 1 ].text() ).toBe( '' );
	expect( buttons[ 0 ].attributes( 'aria-label' ) )
		.toBe( '⧼moderator-toolkit-review-changes-preview-previous⧽' );
	expect( buttons[ 1 ].attributes( 'aria-label' ) )
		.toBe( '⧼moderator-toolkit-review-changes-preview-next⧽' );

	// Codex finds the icon-only button from its slot contents.
	expect( buttons[ 0 ].classes() ).toContain( 'cdx-button--icon-only' );
	expect( buttons[ 1 ].classes() ).toContain( 'cdx-button--icon-only' );
} );

// Undo.

const BAR = '.moderator-toolkit-review-changes__preview__bar';
const FOOTER_PANEL = '.moderator-toolkit-review-changes__preview__panel';

function findUndoButton( wrapper ) {
	return wrapper.find( BAR + ' button' );
}

// A stub that stays after a failed assertion would break the tests that follow.
afterEach( () => {
	delete mw.Api.prototype.postWithEditToken;
	delete mw.Api.prototype.get;
} );

// What the API says of the summary messages, with the user of the revision public.
const SUMMARY_MESSAGES = { query: {
	allmessages: [
		{ name: 'undo-summary', content: 'Undid revision 20 by TestUser' },
		{ name: 'undo-summary-username-hidden', content: 'Undid revision 20 by a hidden user' },
		{ name: 'colon-separator', content: ': ' }
	],
	pages: [ { revisions: [ { user: 'TestUser' } ] } ]
} };

async function openReason( wrapper ) {
	await findUndoButton( wrapper ).trigger( 'click' );
	await wrapper.find( FOOTER_PANEL + ' input' ).setValue( 'Inaccurate' );
}

test( 'offers Undo at the start of the footer, ahead of the steps', () => {
	const wrapper = mountDialog();

	const buttons = wrapper.findAll( BAR + ' button' );
	// Undo, Previous, Next.
	expect( buttons ).toHaveLength( 3 );
	expect( buttons[ 0 ].text() ).toContain( '⧼moderator-toolkit-review-changes-undo-button⧽' );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
} );

test( 'Undo opens the reason in place of the footer, and Cancel closes it', async () => {
	const wrapper = mountDialog();

	await findUndoButton( wrapper ).trigger( 'click' );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( true );
	expect( wrapper.find( BAR ).exists() ).toBe( false );
	expect( wrapper.find( FOOTER_PANEL + ' input' ).exists() ).toBe( true );

	const [ cancel ] = wrapper.findAll( FOOTER_PANEL + ' button' );
	await cancel.trigger( 'click' );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	expect( wrapper.find( BAR ).exists() ).toBe( true );
} );

test( 'confirming undoes the edit with the reason, and says so', async () => {
	const postWithEditToken = vi.fn().mockResolvedValue( { edit: { result: 'Success' } } );
	const get = vi.fn().mockResolvedValue( SUMMARY_MESSAGES );
	mw.Api.prototype.postWithEditToken = postWithEditToken;
	mw.Api.prototype.get = get;
	mw.notify = vi.fn();

	const wrapper = mountDialog();
	await findUndoButton( wrapper ).trigger( 'click' );
	await wrapper.find( FOOTER_PANEL + ' input' ).setValue( 'Inaccurate' );
	const buttons = wrapper.findAll( FOOTER_PANEL + ' button' );
	await buttons[ 1 ].trigger( 'click' );
	await flushPromises();

	expect( postWithEditToken.mock.calls[ 0 ][ 0 ].summary )
		.toBe( 'Undid revision 20 by TestUser: Inaccurate' );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	// Undo stays, as the edit may have to be tried again.
	expect( wrapper.find( BAR ).exists() ).toBe( true );

	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( 'success' );
	expect( message.text() ).toContain( '⧼moderator-toolkit-review-changes-undo-success⧽' );
} );

test( 'Escape in the reason leaves the undo, not the preview', async () => {
	const wrapper = mountDialog();
	await openReason( wrapper );

	await wrapper.find( FOOTER_PANEL + ' input' ).trigger( 'keyup', { key: 'Escape' } );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	expect( wrapper.find( BAR ).exists() ).toBe( true );
	expect( preview.close ).not.toHaveBeenCalled();
} );

test( 'Escape elsewhere in the footer still closes the preview', async () => {
	const wrapper = mountDialog();

	await findUndoButton( wrapper ).trigger( 'keyup', { key: 'Escape' } );

	expect( preview.close ).toHaveBeenCalledOnce();
} );

test( 'Enter in the reason undoes the edit', async () => {
	const postWithEditToken = vi.fn().mockResolvedValue( { edit: { result: 'Success' } } );
	mw.Api.prototype.postWithEditToken = postWithEditToken;
	mw.Api.prototype.get = vi.fn().mockResolvedValue( SUMMARY_MESSAGES );
	mw.notify = vi.fn();
	const wrapper = mountDialog();
	await openReason( wrapper );

	await wrapper.find( FOOTER_PANEL + ' input' ).trigger( 'keydown', { key: 'Enter' } );
	await flushPromises();

	expect( postWithEditToken ).toHaveBeenCalledOnce();
} );

test.each( [
	[ 'while an input method editor composes', { isComposing: true } ],
	// What Safari sends for the Enter that ends a composition.
	[ 'as Safari ends a composition', { keyCode: 229 } ]
] )( 'Enter %s picks a candidate, and does not undo the edit', async ( _, init ) => {
	const postWithEditToken = vi.fn().mockResolvedValue( { edit: { result: 'Success' } } );
	mw.Api.prototype.postWithEditToken = postWithEditToken;
	mw.Api.prototype.get = vi.fn().mockResolvedValue( SUMMARY_MESSAGES );
	const wrapper = mountDialog();
	await openReason( wrapper );

	await wrapper.find( FOOTER_PANEL + ' input' ).trigger( 'keydown', { key: 'Enter', ...init } );
	await flushPromises();

	expect( postWithEditToken ).not.toHaveBeenCalled();
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( true );
} );

test( 'a progress bar shows while the undo is saved', async () => {
	let finish;
	mw.Api.prototype.postWithEditToken = vi.fn().mockReturnValue( new Promise( ( resolve ) => {
		finish = resolve;
	} ) );
	mw.Api.prototype.get = vi.fn().mockResolvedValue( SUMMARY_MESSAGES );
	mw.notify = vi.fn();
	const wrapper = mountDialog();
	await openReason( wrapper );
	expect( wrapper.findComponent( { name: 'CdxProgressBar' } ).exists() ).toBe( false );

	await wrapper.findAll( FOOTER_PANEL + ' button' )[ 1 ].trigger( 'click' );
	await flushPromises();

	const bar = wrapper.findComponent( { name: 'CdxProgressBar' } );
	expect( bar.exists() ).toBe( true );
	expect( bar.find( '[role="progressbar"]' ).attributes( 'aria-label' ) )
		.toBe( '⧼moderator-toolkit-review-changes-undo-saving⧽' );

	finish( { edit: { result: 'Success' } } );
	await flushPromises();

	expect( wrapper.findComponent( { name: 'CdxProgressBar' } ).exists() ).toBe( false );
} );

test.each( [
	[ 'success', 'success', true ],
	// The design gives this one no dismiss button.
	[ 'already-undone', 'notice', false ],
	[ 'cannot-undo', 'error', true ],
	[ 'error', 'error', true ]
] )( 'a %s notice is a %s message', async ( type, messageType, canDismiss ) => {
	const wrapper = mountDialog();

	wrapper.vm.notice = { type, text: 'Words' };
	await nextTick();

	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( messageType );
	expect( message.props( 'allowUserDismiss' ) ).toBe( canDismiss );
} );

test( 'a cannot-undo notice links to the history of the page', async () => {
	const wrapper = mountDialog();

	wrapper.vm.notice = { type: 'cannot-undo', text: null };
	await nextTick();

	const [ url ] = wrapper.vm.cannotUndoMessage.parameters;
	expect( url ).toContain( 'action=history' );
} );

test( 'dismissing a notice removes it', async () => {
	const wrapper = mountDialog();

	wrapper.vm.notice = { type: 'success', text: null };
	await nextTick();
	wrapper.getComponent( { name: 'CdxMessage' } ).vm.$emit( 'user-dismissed' );
	await nextTick();

	expect( wrapper.findComponent( { name: 'CdxMessage' } ).exists() ).toBe( false );
} );

// Thank.

const THANKS_CONFIG = 'wgModeratorToolkitReviewChangesThanks';
const THANK_CONFIRMED = 'moderatortoolkit-reviewchanges-thanks-confirmed';

function enableThanks() {
	mw.config.set( THANKS_CONFIG, { confirmationRequired: true, sendToBots: false } );
	mw.config.set( 'wgUserName', 'Reviewer' );
	mw.user.options.set( THANK_CONFIRMED, null );
	mw.util.isIPAddress = vi.fn().mockReturnValue( false );
	mw.loader.using = vi.fn().mockResolvedValue( undefined );
	mw.Api.prototype.postWithToken = vi.fn().mockResolvedValue( {
		result: { success: 1, recipient: 'TestUser' }
	} );
	mw.Api.prototype.saveOption = vi.fn().mockResolvedValue( {} );
}

afterEach( () => {
	mw.config.set( THANKS_CONFIG, null );
	delete mw.Api.prototype.postWithToken;
	delete mw.Api.prototype.saveOption;
} );

test( 'offers no Thank where Thanks is not installed', () => {
	const wrapper = mountDialog();

	expect( wrapper.text() ).not.toContain( 'moderator-toolkit-review-changes-thank-button' );
} );

test( 'offers Thank beside Undo, ahead of the steps', () => {
	enableThanks();
	const wrapper = mountDialog();

	const buttons = wrapper.findAll( BAR + ' button' );
	// Undo, Thank, Previous, Next.
	expect( buttons ).toHaveLength( 4 );
	expect( buttons[ 0 ].text() ).toContain( '⧼moderator-toolkit-review-changes-undo-button⧽' );
	expect( buttons[ 1 ].text() ).toContain( '⧼moderator-toolkit-review-changes-thank-button⧽' );
} );

test( 'offers no Thank for the reviewer\'s own edit', () => {
	enableThanks();
	mw.config.set( 'wgUserName', 'TestUser' );
	const wrapper = mountDialog();

	expect( wrapper.findAll( BAR + ' button' ) ).toHaveLength( 3 );
} );

test( 'the first Thank asks to confirm in place of the footer, and Cancel closes it', async () => {
	enableThanks();
	const wrapper = mountDialog();

	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( true );
	expect( wrapper.find( BAR ).exists() ).toBe( false );
	expect( wrapper.find( FOOTER_PANEL ).text() )
		.toContain( '⧼moderator-toolkit-review-changes-thank-title⧽' );
	expect( mw.Api.prototype.postWithToken ).not.toHaveBeenCalled();

	await wrapper.findAll( FOOTER_PANEL + ' button' )[ 0 ].trigger( 'click' );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	expect( wrapper.find( BAR ).exists() ).toBe( true );
} );

test( 'confirming thanks the editor, and says so', async () => {
	enableThanks();
	const wrapper = mountDialog();

	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );
	await wrapper.findAll( FOOTER_PANEL + ' button' )[ 1 ].trigger( 'click' );
	await flushPromises();

	expect( mw.Api.prototype.postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	// Thank stays, as the designs have it.
	expect( wrapper.findAll( BAR + ' button' ) ).toHaveLength( 4 );

	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( 'success' );
	expect( message.text() ).toContain( 'moderator-toolkit-review-changes-thank-success' );
} );

test( 'the Thank after the first one sends at once', async () => {
	enableThanks();
	mw.user.options.set( THANK_CONFIRMED, '1' );
	const wrapper = mountDialog();

	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );
	await flushPromises();

	expect( mw.Api.prototype.postWithToken ).toHaveBeenCalledTimes( 1 );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
} );

test( 'Escape in the confirmation of a thanks leaves it, not the preview', async () => {
	enableThanks();
	const wrapper = mountDialog();
	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );

	await wrapper.findAll( FOOTER_PANEL + ' button' )[ 1 ].trigger( 'keyup', { key: 'Escape' } );

	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
	expect( wrapper.find( BAR ).exists() ).toBe( true );
	expect( preview.close ).not.toHaveBeenCalled();
} );

test( 'a progress bar shows while the thanks is sent, and Escape leaves it be', async () => {
	enableThanks();
	let finish;
	mw.Api.prototype.postWithToken = vi.fn().mockReturnValue( new Promise( ( resolve ) => {
		finish = resolve;
	} ) );
	const wrapper = mountDialog();
	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );
	expect( wrapper.findComponent( { name: 'CdxProgressBar' } ).exists() ).toBe( false );

	await wrapper.findAll( FOOTER_PANEL + ' button' )[ 1 ].trigger( 'click' );

	const bar = wrapper.findComponent( { name: 'CdxProgressBar' } );
	expect( bar.exists() ).toBe( true );
	expect( bar.find( '[role="progressbar"]' ).attributes( 'aria-label' ) )
		.toBe( '⧼moderator-toolkit-review-changes-thank-sending⧽' );

	await wrapper.find( FOOTER_PANEL ).trigger( 'keyup', { key: 'Escape' } );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( true );

	finish( { result: { success: 1, recipient: 'TestUser' } } );
	await flushPromises();

	expect( wrapper.findComponent( { name: 'CdxProgressBar' } ).exists() ).toBe( false );
	expect( wrapper.find( FOOTER_PANEL ).exists() ).toBe( false );
} );

test( 'Thank on an edit already thanked shows the note that has no dismiss button', async () => {
	enableThanks();
	mw.user.options.set( THANK_CONFIRMED, '1' );
	const wrapper = mountDialog();

	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );
	await flushPromises();
	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );

	expect( mw.Api.prototype.postWithToken ).toHaveBeenCalledTimes( 1 );
	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( 'notice' );
	expect( message.props( 'allowUserDismiss' ) ).toBe( false );
	expect( message.text() ).toContain( 'moderator-toolkit-review-changes-thank-already-thanked' );
} );

test.each( [
	[ 'thanked', 'success', true ],
	[ 'already-thanked', 'notice', false ],
	[ 'thank-error', 'error', true ]
] )( 'a %s notice is a %s message', async ( type, messageType, canDismiss ) => {
	const wrapper = mountDialog();

	wrapper.vm.notice = { type, text: 'Words' };
	await nextTick();

	const message = wrapper.getComponent( { name: 'CdxMessage' } );
	expect( message.props( 'type' ) ).toBe( messageType );
	expect( message.props( 'allowUserDismiss' ) ).toBe( canDismiss );
} );

test( 'only one panel is open at a time', async () => {
	enableThanks();
	const wrapper = mountDialog();

	await wrapper.findAll( BAR + ' button' )[ 1 ].trigger( 'click' );
	expect( wrapper.findAll( FOOTER_PANEL ) ).toHaveLength( 1 );
	expect( wrapper.find( FOOTER_PANEL + ' input' ).exists() ).toBe( false );

	// The panel for Undo is reached through the shared state, as the bar that
	// holds the button is gone while the panel for Thank is open.
	wrapper.vm.startUndo();
	await nextTick();

	expect( wrapper.findAll( FOOTER_PANEL ) ).toHaveLength( 1 );
	expect( wrapper.find( FOOTER_PANEL + ' input' ).exists() ).toBe( true );
} );
