import { vi, beforeEach, describe, test, expect } from 'vitest';
import { nextTick, reactive, ref } from 'vue';

vi.mock( '/resources/ext.moderatorToolkit.reviewChanges/composables/useReviewChangesFeed.js', () => {
	const feed = {
		feedState: reactive( {
			items: [],
			isLoading: false,
			isLoadingMore: false,
			hasMore: false,
			isIncomplete: false,
			error: null
		} ),
		load: vi.fn(),
		loadMore: vi.fn()
	};
	return { useReviewChangesFeed: () => feed };
} );

function item( revid ) {
	return {
		id: 'recentchanges-' + revid,
		revid,
		// eslint-disable-next-line camelcase
		old_revid: revid - 1,
		title: 'Page ' + revid
	};
}

// The preview keeps one state for the whole module, so each test starts from a
// module registry of its own rather than from whatever the last one left.
let feedState;
let loadMore;
let preview;

beforeEach( async () => {
	vi.resetModules();

	const feed = await import( '/resources/ext.moderatorToolkit.reviewChanges/composables/useReviewChangesFeed.js' );
	( { feedState, loadMore } = feed.useReviewChangesFeed() );
	feedState.items = [ item( 10 ), item( 20 ), item( 30 ) ];
	feedState.hasMore = false;
	loadMore.mockReset();

	const module = await import( '/resources/ext.moderatorToolkit.reviewChanges/composables/useDiffPreview.js' );
	preview = module.useDiffPreview();
} );

test( 'opens on the item the card names, and marks it read', () => {
	preview.open( 'recentchanges-20' );

	expect( preview.isOpen.value ).toBe( true );
	expect( preview.currentItem.value.revid ).toBe( 20 );
	expect( preview.visitedIds.has( 'recentchanges-20' ) ).toBe( true );
} );

test( 'opens nothing for an id the feed does not hold', () => {
	preview.open( 'recentchanges-999' );

	expect( preview.isOpen.value ).toBe( false );
} );

test( 'closing leaves no item open', () => {
	preview.open( 'recentchanges-10' );
	preview.close();

	expect( preview.isOpen.value ).toBe( false );
	expect( preview.currentItem.value ).toBe( null );
} );

describe( 'stepping through the queue', () => {
	test( 'next shows the following edit and marks it read', async () => {
		preview.open( 'recentchanges-10' );
		await preview.next();

		expect( preview.currentItem.value.revid ).toBe( 20 );
		expect( preview.visitedIds.has( 'recentchanges-20' ) ).toBe( true );
	} );

	test( 'back shows the edit before it', async () => {
		preview.open( 'recentchanges-30' );
		preview.previous();

		expect( preview.currentItem.value.revid ).toBe( 20 );
	} );

	test( 'the first edit has nothing behind it', () => {
		preview.open( 'recentchanges-10' );

		expect( preview.hasPrevious.value ).toBe( false );

		preview.previous();

		expect( preview.currentItem.value.revid ).toBe( 10 );
	} );

	test( 'next past the last loaded edit asks the feed for another page', async () => {
		feedState.hasMore = true;
		loadMore.mockImplementation( () => {
			feedState.items = feedState.items.concat( [ item( 40 ) ] );
			feedState.hasMore = false;
		} );

		preview.open( 'recentchanges-30' );
		await preview.next();

		expect( loadMore ).toHaveBeenCalledOnce();
		expect( preview.currentItem.value.revid ).toBe( 40 );
	} );

	test( 'next with no page left reaches the end state', async () => {
		preview.open( 'recentchanges-30' );
		await preview.next();

		expect( preview.atEnd.value ).toBe( true );
		// The dialog stays up to show the end state.
		expect( preview.isOpen.value ).toBe( true );
	} );

	test( 'next past a page that turns out to be empty reaches the end state', async () => {
		feedState.hasMore = true;
		loadMore.mockImplementation( () => {
			feedState.hasMore = false;
		} );

		preview.open( 'recentchanges-30' );
		await preview.next();

		expect( preview.atEnd.value ).toBe( true );
	} );

	test( 'back steps off the end, to the edit before the last one', async () => {
		preview.open( 'recentchanges-30' );
		await preview.next();
		preview.previous();

		// The last edit stayed on screen at the end, thus Back is an ordinary
		// step rather than a way out of a separate end state.
		expect( preview.atEnd.value ).toBe( false );
		expect( preview.currentItem.value.revid ).toBe( 20 );
	} );

	test( 'next past a page that adds nothing stays off the end state while more is left', async () => {
		// A failed page, or one already in flight, resolves with nothing added
		// and the feed still holding its continuation.
		feedState.hasMore = true;
		loadMore.mockResolvedValue( undefined );

		preview.open( 'recentchanges-30' );
		await preview.next();

		expect( preview.atEnd.value ).toBe( false );
		expect( preview.currentItem.value.revid ).toBe( 30 );
	} );

	test( 'closing while next waits on a page keeps the preview closed', async () => {
		feedState.hasMore = true;
		let resolvePage;
		loadMore.mockImplementation( () => new Promise( ( resolve ) => {
			resolvePage = () => {
				feedState.items = feedState.items.concat( [ item( 40 ) ] );
				resolve();
			};
		} ) );

		preview.open( 'recentchanges-30' );
		const advance = preview.next();
		preview.close();
		resolvePage();
		await advance;

		expect( preview.isOpen.value ).toBe( false );
	} );
} );

describe( 'the URL', () => {
	// The dashboard's one route is /:module(.*). A push that names no path
	// fails on the bare dashboard, so this router fails on it everywhere.
	function fakeRouter( hash = '', path = '/' ) {
		const currentRoute = ref( { path, hash } );
		return {
			currentRoute,
			push: vi.fn( ( to ) => {
				if ( typeof to.path !== 'string' ) {
					return Promise.reject( new Error( 'Missing required param "module"' ) );
				}
				currentRoute.value = { path: to.path, hash: to.hash };
				return Promise.resolve();
			} )
		};
	}

	test( 'names the open edit', () => {
		const router = fakeRouter();
		preview.attachRouter( router );
		preview.open( 'recentchanges-20' );

		expect( router.push ).toHaveBeenCalledWith( { path: '/', hash: '#diff/20' } );
	} );

	test( 'is emptied when the preview closes', () => {
		const router = fakeRouter();
		preview.attachRouter( router );
		preview.open( 'recentchanges-20' );
		preview.close();

		expect( router.push ).toHaveBeenLastCalledWith( { path: '/', hash: '' } );
	} );

	test( 'opens the edit a deep link names', () => {
		preview.attachRouter( fakeRouter( '#diff/30' ) );

		expect( preview.currentItem.value.revid ).toBe( 30 );
	} );

	test( 'ignores a hash that names no preview', () => {
		preview.attachRouter( fakeRouter( '#somewhere-else' ) );

		expect( preview.isOpen.value ).toBe( false );
	} );

	test( 'a step the browser takes moves the preview', async () => {
		const router = fakeRouter();
		preview.attachRouter( router );
		preview.open( 'recentchanges-30' );
		// The router publishes the first navigation before the second starts,
		// as a browser does. Both in one tick would be a single change.
		await nextTick();

		router.currentRoute.value = { path: '/', hash: '#diff/10' };
		await nextTick();

		expect( preview.currentItem.value.revid ).toBe( 10 );
	} );

	test( 'back out of the last preview closes it', async () => {
		const router = fakeRouter();
		preview.attachRouter( router );
		preview.open( 'recentchanges-10' );
		await nextTick();

		router.currentRoute.value = { path: '/', hash: '' };
		await nextTick();

		expect( preview.isOpen.value ).toBe( false );
	} );

	test( 'a deep link to an edit further down the feed pages towards it', async () => {
		feedState.hasMore = true;
		loadMore.mockImplementation( () => {
			feedState.items = feedState.items.concat( [ item( 40 ) ] );
			feedState.hasMore = false;
		} );

		preview.attachRouter( fakeRouter( '#diff/40' ) );
		await nextTick();

		expect( loadMore ).toHaveBeenCalledOnce();
		expect( preview.currentItem.value.revid ).toBe( 40 );
	} );

	test( 'a deep link to an edit the feed never reaches opens nothing', async () => {
		preview.attachRouter( fakeRouter( '#diff/999' ) );
		await nextTick();

		expect( loadMore ).not.toHaveBeenCalled();
		expect( preview.isOpen.value ).toBe( false );
	} );
} );

describe( 'a feed that reloads under the preview', () => {
	test( 'keeps the preview on the edit it was showing', async () => {
		preview.open( 'recentchanges-20' );

		// A reload puts a newer edit on top, so every index moves.
		feedState.items = [ item( 5 ) ].concat( feedState.items );
		await nextTick();

		expect( preview.currentItem.value.revid ).toBe( 20 );
	} );

	test( 'closes the preview when the edit is gone', async () => {
		preview.open( 'recentchanges-20' );

		feedState.items = [ item( 10 ), item( 30 ) ];
		await nextTick();

		expect( preview.isOpen.value ).toBe( false );
	} );
} );
