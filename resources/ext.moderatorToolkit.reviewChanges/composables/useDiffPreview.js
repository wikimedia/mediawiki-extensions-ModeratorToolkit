/**
 * @file composables/useDiffPreview.js
 *
 * Which edit the diff preview shows, and the queue it moves through.
 *
 * The queue is the feed itself, so this reads useReviewChangesFeed() rather
 * than holding a list of its own: Next past the last loaded edit asks the feed
 * for another page, exactly as the show more button does, and the summary
 * card's three-item cap never limits it.
 *
 * The open edit lives in the URL hash (`#diff/<revid>`), so a preview can be
 * linked to and the browser's own Back steps through the queue. The hash is
 * the single source of truth while a router is attached: every control pushes
 * it and the watcher below applies it, so a step the reader takes and a step
 * the browser takes follow the same path.
 */

const { computed, reactive, ref, watch } = require( 'vue' );
const { useReviewChangesFeed } = require( './useReviewChangesFeed.js' );

const HASH_PREFIX = '#diff/';

// How many further pages a deep link may ask for while looking for its
// revision. A link to an edit that has fallen far down the feed opens nothing
// rather than paging to the end of recent changes.
const MAX_DEEP_LINK_PAGES = 3;

const { feedState, loadMore } = useReviewChangesFeed();

// Index into feedState.items, or null when the preview is closed.
const index = ref( null );
// Whether Next has run out of edits. The edit on screen stays, and the dialog
// says so in a message that waits for the reader to dismiss it.
const atEnd = ref( false );
// Whether Next is waiting on a further page of the feed.
const isAdvancing = ref( false );
// Ids of every item the preview has displayed. The card greys itself from
// this, which is what marks an edit read.
const visitedIds = reactive( new Set() );

// The dashboard's router, once a mounted island hands it over. Null outside
// the dashboard app, and in a unit test, and then the state below is set
// directly instead of through the URL.
let router = null;
// Revision a deep link named that the feed has not reached yet.
let pendingRevid = null;
let deepLinkPages = 0;
// The revision on screen, kept beside the index because a feed that reloads
// under the preview moves every index but keeps the revisions it still holds.
let openRevid = null;

/**
 * The revision in a hash, or null where the hash names no preview.
 *
 * @param {string} hash
 * @return {?number}
 */
function revidFromHash( hash ) {
	if ( !hash || hash.indexOf( HASH_PREFIX ) !== 0 ) {
		return null;
	}

	const revid = parseInt( hash.slice( HASH_PREFIX.length ), 10 );

	return isNaN( revid ) ? null : revid;
}

/**
 * Show the item at an index, and mark it read.
 *
 * @param {?number} value Index into feedState.items, or null to close.
 */
function show( value ) {
	index.value = value;
	atEnd.value = false;

	const item = value === null ? null : feedState.items[ value ];
	openRevid = item ? item.revid : null;

	if ( item ) {
		visitedIds.add( item.id );
	}
}

/**
 * Open the preview on whatever revision the current hash names.
 *
 * A revision the feed has not loaded yet leaves the preview closed and asks
 * for another page, up to MAX_DEEP_LINK_PAGES of them.
 *
 * @param {string} hash
 */
function applyHash( hash ) {
	const revid = revidFromHash( hash );

	if ( revid === null ) {
		pendingRevid = null;
		deepLinkPages = 0;
		show( null );
		return;
	}

	const found = feedState.items.findIndex( ( item ) => item.revid === revid );

	if ( found !== -1 ) {
		pendingRevid = null;
		// The next deep link gets its own budget: this one is answered.
		deepLinkPages = 0;
		show( found );
		return;
	}

	pendingRevid = revid;

	if ( feedState.hasMore && deepLinkPages < MAX_DEEP_LINK_PAGES ) {
		deepLinkPages++;
		loadMore();
	}
}

/**
 * Move the preview to a revision, through the URL where there is one.
 *
 * @param {?number} revid The revision to show, or null to close.
 */
function go( revid ) {
	const hash = revid === null ? '' : HASH_PREFIX + revid;

	// Applied here as well as in the watcher below, because the router
	// publishes a navigation a tick after it is asked for: a second press of
	// Next would otherwise read the position the first one has not written
	// yet. Applying the same hash twice does nothing the second time.
	applyHash( hash );

	if ( router ) {
		router.push( { path: router.currentRoute.value.path, hash } );
	}
}

// Every load replaces the array, so this follows a further page and a reload
// alike.
watch( () => feedState.items, () => {
	// A page that lands while a deep link is waiting may hold its revision.
	if ( pendingRevid !== null ) {
		applyHash( HASH_PREFIX + pendingRevid );
		return;
	}

	if ( openRevid === null ) {
		return;
	}

	// A reload, from the personalization panel or a retry, can move the open
	// edit or drop it. Following it keeps the preview on the edit the reader
	// is looking at rather than on whatever took its place.
	const found = feedState.items.findIndex( ( item ) => item.revid === openRevid );

	if ( found === -1 ) {
		close();
	} else {
		index.value = found;
	}
} );

/**
 * Hand the dashboard's router to the preview, so the open edit rides in the
 * URL. Called once, by the island, after it mounts.
 *
 * @param {Object} value A vue-router instance.
 */
function attachRouter( value ) {
	if ( router ) {
		return;
	}

	router = value;

	watch(
		() => router.currentRoute.value.hash,
		( hash ) => applyHash( hash ),
		{ immediate: true }
	);
}

const currentItem = computed(
	() => index.value === null ? null : ( feedState.items[ index.value ] || null )
);

const isOpen = computed( () => index.value !== null );

// The last edit stays on screen when Next runs out, thus Back is an ordinary
// step from there and needs no special case.
const hasPrevious = computed( () => index.value > 0 );

/**
 * Open the preview on a feed item.
 *
 * @param {string} id The item's feed id.
 */
function open( id ) {
	const item = feedState.items.find( ( value ) => value.id === id );

	if ( item ) {
		go( item.revid );
	}
}

/**
 * Close the preview.
 */
function close() {
	go( null );
}

/**
 * Show the next edit, loading another page of the feed where the preview has
 * reached the last one. With no edit left, the dialog moves to its end state.
 *
 * @return {Promise<void>}
 */
async function next() {
	if ( atEnd.value || index.value === null ) {
		return;
	}

	const at = index.value;

	if ( at + 1 >= feedState.items.length && feedState.hasMore ) {
		isAdvancing.value = true;
		try {
			await loadMore();
		} finally {
			isAdvancing.value = false;
		}

		// The reader closed the preview or stepped away while the page loaded.
		// Do not move the preview from where the reader put it.
		if ( index.value !== at ) {
			return;
		}
	}

	const item = feedState.items[ at + 1 ];

	if ( item ) {
		go( item.revid );
	} else if ( !feedState.hasMore ) {
		// A page that failed, or one that another request already loads,
		// adds nothing but leaves more in the feed. Only an empty feed ends.
		atEnd.value = true;
	}
}

/**
 * Show the previous edit. A step away also leaves the end state, because
 * show() clears it.
 */
function previous() {
	if ( index.value > 0 ) {
		go( feedState.items[ index.value - 1 ].revid );
	}
}

/**
 * @return {Object} The shared preview state and its controls.
 */
function useDiffPreview() {
	return {
		atEnd,
		attachRouter,
		close,
		currentItem,
		hasPrevious,
		isAdvancing,
		isOpen,
		next,
		open,
		previous,
		visitedIds
	};
}

module.exports = { useDiffPreview };
