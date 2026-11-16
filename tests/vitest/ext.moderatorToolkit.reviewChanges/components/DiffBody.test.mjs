import { vi, beforeEach, test, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

vi.mock( '/resources/ext.moderatorToolkit.reviewChanges/visualDiff.js', () => ( {
	isSupported: () => true,
	canPreview: vi.fn( () => true ),
	createDiffElement: vi.fn()
} ) );

import {
	canPreview,
	createDiffElement
} from '/resources/ext.moderatorToolkit.reviewChanges/visualDiff.js';
import DiffBody from '/resources/ext.moderatorToolkit.reviewChanges/components/DiffBody.vue';

const item = {
	id: 'recentchanges-20',
	title: 'TestTitle',
	revid: 20,
	// eslint-disable-next-line camelcase
	old_revid: 19,
	feedorigin: 'recentchanges'
};

// The edit after the one above, for the tests that step on to it.
function nextItem() {
	// eslint-disable-next-line camelcase
	return Object.assign( {}, item, { revid: 30, old_revid: 29 } );
}

// Stands in for the ve.ui.DiffElement that VisualEditor builds. It owns its own
// DOM, so the component only appends it and measures it.
function fakeDiffElement() {
	const node = document.createElement( 'div' );
	node.className = 'fake-visual-diff';
	return {
		$element: Object.assign( [ node ], { remove: () => node.remove() } ),
		positionDescriptions: vi.fn()
	};
}

mw.util.debounce = ( fn ) => fn;

beforeEach( () => {
	canPreview.mockReset();
	canPreview.mockReturnValue( true );
	createDiffElement.mockReset();
} );

test( 'shows a progress bar while the diff builds', async () => {
	createDiffElement.mockReturnValue( new Promise( () => {} ) );

	const wrapper = mount( DiffBody, { props: { item } } );
	await nextTick();

	expect( wrapper.find( '.cdx-progress-bar' ).exists() ).toBe( true );
} );

test( 'mounts the diff VisualEditor builds, and positions it', async () => {
	const diffElement = fakeDiffElement();
	createDiffElement.mockResolvedValue( diffElement );

	const wrapper = mount( DiffBody, { props: { item } } );
	await nextTick();
	await nextTick();

	expect( wrapper.find( '.fake-visual-diff' ).exists() ).toBe( true );
	expect( wrapper.find( '.cdx-progress-bar' ).exists() ).toBe( false );
	// The descriptions beside the diff are placed from measurements, which are
	// only right once the diff is on screen.
	expect( diffElement.positionDescriptions ).toHaveBeenCalled();
} );

test( 'offers the full diff for an edit no visual diff can be built for', async () => {
	canPreview.mockReturnValue( false );

	const wrapper = mount( DiffBody, { props: { item } } );
	await nextTick();

	expect( createDiffElement ).not.toHaveBeenCalled();
	expect( wrapper.text() )
		.toContain( '⧼moderator-toolkit-review-changes-preview-unavailable⧽' );
	expect( wrapper.get( 'a' ).attributes( 'href' ) ).toContain( 'diff=20' );
} );

test( 'offers the full diff when the build fails', async () => {
	createDiffElement.mockRejectedValue( new Error( 'no Parsoid HTML' ) );

	const wrapper = mount( DiffBody, { props: { item } } );
	await nextTick();
	await nextTick();

	expect( wrapper.text() )
		.toContain( '⧼moderator-toolkit-review-changes-preview-error⧽' );
	expect( wrapper.get( 'a' ).attributes( 'href' ) ).toContain( 'diff=20' );
} );

test( 'builds the diff again for the next edit, and drops the one before it', async () => {
	const first = fakeDiffElement();
	const second = fakeDiffElement();
	second.$element[ 0 ].className = 'fake-visual-diff second';
	createDiffElement.mockResolvedValueOnce( first ).mockResolvedValueOnce( second );

	const wrapper = mount( DiffBody, { props: { item } } );
	await nextTick();
	await nextTick();

	await wrapper.setProps( { item: nextItem() } );
	await nextTick();
	await nextTick();

	expect( createDiffElement ).toHaveBeenCalledTimes( 2 );
	expect( wrapper.findAll( '.fake-visual-diff' ) ).toHaveLength( 1 );
	expect( wrapper.find( '.second' ).exists() ).toBe( true );
} );

test( 'a build the reader has moved on from never renders', async () => {
	const stale = fakeDiffElement();
	const current = fakeDiffElement();
	current.$element[ 0 ].className = 'fake-visual-diff current';

	let resolveStale;
	createDiffElement
		.mockReturnValueOnce( new Promise( ( resolve ) => {
			resolveStale = resolve;
		} ) )
		.mockResolvedValueOnce( current );

	const wrapper = mount( DiffBody, { props: { item } } );
	await wrapper.setProps( { item: nextItem() } );
	await nextTick();
	await nextTick();

	resolveStale( stale );
	await nextTick();

	expect( wrapper.findAll( '.fake-visual-diff' ) ).toHaveLength( 1 );
	expect( wrapper.find( '.current' ).exists() ).toBe( true );
} );
