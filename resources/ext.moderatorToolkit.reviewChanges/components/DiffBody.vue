<template>
	<div class="moderator-toolkit-review-changes__diff-body">
		<cdx-progress-bar
			v-if="isLoading"
			:aria-label="loadingLabel"
		></cdx-progress-bar>

		<div
			v-else-if="message"
			class="moderator-toolkit-review-changes__diff-body__message"
		>
			<p>{{ message }}</p>

			<a :href="fullDiffUrl" target="_blank">
				{{ fullDiffLabel }}
			</a>
		</div>

		<!-- ve.ui.DiffElement is OOUI, so its DOM is appended here rather than
			rendered by Vue. -->
		<div v-show="!isLoading && !message" ref="mount"></div>
	</div>
</template>

<script>
const { defineComponent, markRaw } = require( 'vue' );
const { CdxProgressBar } = require( '../codex.js' );
const { canPreview, createDiffElement } = require( '../visualDiff.js' );
const { diffUrl } = require( '../utils.js' );

/**
 * The visual diff of one edit.
 *
 * Every state that is not a diff ends in the same place: a link to the full
 * diff page. A visual diff cannot be built for a page creation, and building
 * one can fail on a content model VisualEditor does not handle, so the reader
 * always keeps the diff the card used to link to.
 */
module.exports = defineComponent( {
	name: 'DiffBody',
	components: { CdxProgressBar },
	props: {
		item: {
			type: Object,
			required: true
		}
	},
	setup() {
		return {
			loadingLabel: mw.msg( 'moderator-toolkit-review-changes-preview-loading' ),
			fullDiffLabel: mw.msg( 'moderator-toolkit-review-changes-preview-full-diff' )
		};
	},
	data() {
		return {
			isLoading: false,
			// The text of whatever stopped a diff from showing, or '' for none.
			message: '',
			// The ve.ui.DiffElement on screen, which this component owns. Kept
			// raw: it is a large OOUI object that owns its own DOM, and making
			// it reactive would walk all of it to no purpose.
			diffElement: null,
			// Identifies the build in flight, so a revision the reader has
			// already moved on from cannot render over the one they are on.
			buildId: 0,
			// The debounced positioner, bound once so it can be unbound again.
			reposition: null
		};
	},
	computed: {
		fullDiffUrl() {
			return diffUrl( this.item );
		}
	},
	methods: {
		/**
		 * Drop the diff on screen, so the next one does not render under it.
		 */
		clear() {
			if ( this.diffElement ) {
				this.diffElement.$element.remove();
				this.diffElement = null;
			}
		},
		/**
		 * The descriptions beside the diff are positioned from measurements, so
		 * they are only right once the element is laid out and visible, and
		 * again at every width.
		 */
		position() {
			if ( this.diffElement ) {
				this.diffElement.positionDescriptions();
			}
		},
		async build() {
			this.clear();

			const buildId = ++this.buildId;

			if ( !canPreview( this.item ) ) {
				this.isLoading = false;
				this.message = mw.msg( 'moderator-toolkit-review-changes-preview-unavailable' );
				return;
			}

			this.isLoading = true;
			this.message = '';

			let diffElement;
			try {
				diffElement = await createDiffElement( this.item );
			} catch ( error ) {
				mw.log.error( error );
				if ( buildId === this.buildId ) {
					this.isLoading = false;
					this.message = mw.msg( 'moderator-toolkit-review-changes-preview-error' );
				}
				return;
			}

			// The reader moved on while this was building.
			if ( buildId !== this.buildId ) {
				return;
			}

			this.isLoading = false;
			this.diffElement = markRaw( diffElement );
			this.$refs.mount.appendChild( diffElement.$element[ 0 ] );
			// v-show above only reveals the container on the next render, and
			// positioning measures a hidden element as zero-width.
			await this.$nextTick();
			this.position();
		}
	},
	watch: {
		'item.revid'() {
			this.build();
		}
	},
	mounted() {
		this.reposition = mw.util.debounce( () => this.position(), 250 );
		window.addEventListener( 'resize', this.reposition );
		this.build();
	},
	unmounted() {
		window.removeEventListener( 'resize', this.reposition );
		// Nothing can render after this, so the build in flight is abandoned.
		this.buildId++;
		this.clear();
	}
} );
</script>

<style lang="less">
@import 'mediawiki.skin.variables.less';

.moderator-toolkit-review-changes__diff-body {
	&__message {
		color: @color-subtle;
	}

	// The diff wraps long text, so the reader does not scroll sideways to read
	// it. A long word or URL breaks where it must, and preformatted text wraps
	// at the edge. A wide table still scrolls, because VisualEditor gives the
	// diff content its own horizontal scroll.
	.mw-parser-output {
		overflow-wrap: anywhere;

		pre {
			white-space: pre-wrap;
		}
	}
}
</style>
