if (!this.polyChain) {
	polyChain = {
		windowPosition: "",
		windowZOrder: "",
		sourcePatternIndex: 0,
		chainStart: 0,
		chainLength: 8,
		sourcePattern: null,
		loopRows: [ ],
		zero: 0,
		lastPresetId: 0,
		lastSelected: -1,
		syncedOn: false,
		outOfSyncOn: true,
		stateHistory: { },
		historyKeys: [ ]
	};
}

Object.assign(polyChain, {
	// How many generated chains are remembered for undo and redo.
	HISTORY_CAP: 200,

	startup: function() {
		if (!this.sourcePattern) {
			this.captureCurrentSource();
		}

		// Make the next tick compare the display with the document.
		this.lastPresetId = 0;
		this.lastSelected = -1;
	},
	capture: {
		execute: function() {
			saveUndo("Capture Pattern " + polyChain.selectedPatternLetter());
			polyChain.captureCurrentSource();
			polyChain.generate();
		}
	},
	// Takes the selected pattern as the source and sets every loop to the whole of it.
	captureCurrentSource: function() {
		var i;

		this.sourcePatternIndex = selected("pattern");
		this.updateChainStart();
		this.sourcePattern = this.captureSourcePattern();

		for (i = 0; i < CHANNEL_COUNT; ++i) {
			this.loopRows[i].reset(this.sourcePattern.steps);
		}
	},
	updateChainStart: function() {
		this.chainStart = Math.min(this.sourcePatternIndex, PATTERN_COUNT - this.chainLength);
	},
	setChainLength: function(length) {
		var next = clamp(Math.round(+length), 1, PATTERN_COUNT);

		if (next !== this.chainLength) {
			saveUndo("Set Chain Length", true);
			this.chainLength = next;
			this.updateChainStart();
			this.generate();
		}
	},
	captureSourcePattern: function() {
		var source = getElement("pattern");
		var captured = {
			steps: source.steps,
			channels: [ ]
		};
		var ch;
		var step;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			var sourceChannel = source.channels[ch];
			var channel = captured.channels[ch] = {
				triggers: [ ],
				accents: [ ],
				fills: [ ]
			};

			for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
				var active = (step < source.steps);
				channel.triggers[step] = (active ? !!sourceChannel.triggers[step] : false);
				channel.accents[step] = (active ? !!sourceChannel.accents[step] : false);
				channel.fills[step] = (active ? !!sourceChannel.fills[step] : false);
			}
		}

		return captured;
	},
	hashChainRegion: function(preset, start, length) {
		// Fingerprint of a chained pattern block [start, start+length), used as
		// the memo key in stateHistory to recognise whether Microtonic currently
		// holds a chain this script generated.
		//
		// Mixing must stay inside 32-bit integer range. A classic FNV
		// `hash = (hash + v) * 16777619` overflows 2^53 within a couple of
		// iterations, and over ~1000 step values the rounding noise swamps the
		// content (early steps stop affecting the result). The `* 31` form below
		// keeps every intermediate an exact int32 via `<< 5` + `| 0`.
		var hash = 0;
		var patternOffset;
		var ch;
		var step;

		for (patternOffset = 0; patternOffset < length; ++patternOffset) {
			var pattern = preset.patterns[start + patternOffset];

			hash = (((hash << 5) - hash) + pattern.steps) | 0;
			hash = (((hash << 5) - hash) + (pattern.chained ? 1 : 0)) | 0;

			for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
				var channel = pattern.channels[ch];

				for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
					var bits = (channel.triggers[step] ? 1 : 0)
						| (channel.accents[step] ? 2 : 0)
						| (channel.fills[step] ? 4 : 0);
					hash = (((hash << 5) - hash) + bits) | 0;
				}
			}
		}

		return hash >>> 0;
	},
	walkChain: function(preset, c) {
		// The "current chain" is the maximal run of `chained` patterns containing
		// the current pattern. (`chained` on pattern i means it plays into i+1.)
		// Returns [start, end] inclusive.
		var patterns = preset.patterns;
		var s = c;
		var e = c;

		while (s > 0 && patterns[s - 1].chained) {
			--s;
		}
		while (e < PATTERN_COUNT - 1 && patterns[e].chained) {
			++e;
		}

		return [ s, e ];
	},
	snapshotLoops: function() {
		var loops = [ ];
		var i;

		for (i = 0; i < CHANNEL_COUNT; ++i) {
			loops[i] = [ this.loopRows[i].start, this.loopRows[i].length ];
		}

		return loops;
	},
	rememberState: function(hash) {
		// Memoise the inputs (source buffer + loop windows) that produced this
		// chain, keyed by the chain's content hash, so undo/redo onto it can be
		// recognised and the UI restored. The source is held by reference (it
		// only changes on Capture and is never mutated after), so all the
		// loop/length states between two captures share one object.
		if (!this.stateHistory[hash]) {
			this.historyKeys.push(hash);

			if (this.historyKeys.length > this.HISTORY_CAP) {
				delete this.stateHistory[this.historyKeys.shift()];
			}
		}

		this.stateHistory[hash] = {
			source: this.sourcePattern,
			loops: this.snapshotLoops()
		};
	},
	restore: function(entry, s, e) {
		var i;

		this.sourcePattern = entry.source;
		this.sourcePatternIndex = s;
		this.chainStart = s;
		this.chainLength = e - s + 1;

		for (i = 0; i < CHANNEL_COUNT; ++i) {
			this.loopRows[i].setLoop(entry.loops[i][0], entry.loops[i][1]);
		}
	},
	// The display shows the chain that is in the document, or it does not. The window has a view for each case,
	// and a view takes its visibility from a variable, so there are two.
	setSynced: function(on) {
		this.syncedOn = on;
		this.outOfSyncOn = !on;
	},
	checkSync: function() {
		// Cheap gate: only work when the preset id (any document change) or the
		// current pattern selection has moved since last time.
		var id = getElementId("preset");
		var c = selected("pattern");

		if (id === this.lastPresetId && c === this.lastSelected) {
			return;
		}

		this.lastPresetId = id;
		this.lastSelected = c;

		var preset = getElement("preset");
		var ch;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			this.loopRows[ch].setMuted(!!preset.mutes[ch]);
		}

		var range = this.walkChain(preset, c);
		var s = range[0];
		var e = range[1];
		var entry = this.stateHistory[this.hashChainRegion(preset, s, e - s + 1)];

		if (entry) {
			// Recognised: a chain we generated. Restore the source + loops that
			// produced it so the display matches the document.
			this.restore(entry, s, e);
		}

		this.setSynced(!!entry);
	},
	generate: function() {
		var preset = getElement("preset");
		var patternOffset;
		var ch;
		var step;

		if (this.chainStart > 0) {
			preset.patterns[this.chainStart - 1].chained = false;
		}

		for (patternOffset = 0; patternOffset < this.chainLength; ++patternOffset) {
			var patternIndex = this.chainStart + patternOffset;
			var pattern = preset.patterns[patternIndex];
			pattern.steps = PATTERN_STEP_COUNT;

			// The `chained` field exists only on patterns 0..PATTERN_COUNT - 2.
			// The final preset pattern has no next pattern to chain into, so it
			// is already a natural loop boundary and must not be written.
			if (patternIndex < PATTERN_COUNT - 1) {
				pattern.chained = (patternOffset < this.chainLength - 1);
			}

			for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
				var sourceChannel = this.sourcePattern.channels[ch];
				var targetChannel = pattern.channels[ch];
				var loopRow = this.loopRows[ch];
				var patternBaseStep = patternOffset * PATTERN_STEP_COUNT;

				for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
					var sourceStep = loopRow.sourceStep(patternBaseStep + step);
					targetChannel.triggers[step] = sourceChannel.triggers[sourceStep];
					targetChannel.accents[step] = sourceChannel.accents[sourceStep];
					targetChannel.fills[step] = sourceChannel.fills[sourceStep];
				}
			}
		}

		preset.modified = true;
		setElement("preset", preset);

		// Record the inputs that produced this chain (for undo/redo restore) and
		// mark our own write so checkSync() does not flag it as external.
		this.rememberState(this.hashChainRegion(preset, this.chainStart, this.chainLength));
		this.lastPresetId = getElementId("preset");
		this.lastSelected = selected("pattern");
		this.setSynced(true);
	},
	stepX: function(step) {
		// Left edge of a step within a row band, in layout pixels: 16 per step plus 4 extra after every fourth. Must
		// match the row geometry in PolyChain_main.cushy.
		return step * 16 + (step >> 2) * 4;
	},
	updatePlayheads: function() {
		// Refresh the play-position markers once per tick (registered as a repeating
		// autoexecs action). One getElement("visuals") drives all rows; each row's
		// marker is a single overlay group moved via its `playX` offset and shown via
		// `playOn`, so there is no per-cell state to write.
		//
		// The sync check rides on this same tick rather than registering its own
		// `repeat` autoexec, so there is a single per-frame entry point.
		this.checkSync();

		var visuals = getElement("visuals");
		var playing = visuals.isPlaying
			&& this.syncedOn
			&& visuals.currentPattern >= this.chainStart
			&& visuals.currentPattern < this.chainStart + this.chainLength;
		var chainPosition = (visuals.currentPattern - this.chainStart) * PATTERN_STEP_COUNT + visuals.currentStep;
		var ch;
		var row;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			row = this.loopRows[ch];
			row.playOn = playing;

			if (playing) {
				row.playX = this.stepX(row.sourceStep(chainPosition));
			}
		}
	},
	selectedPatternLetter: function() {
		return String.fromCharCode(65 + selected("pattern"));
	},
	captureCaption: {
		get: function() {
			return "Capture pattern " + polyChain.selectedPatternLetter();
		}
	},
	chainLengthControl: {
		get: function() {
			return "Repeat " + polyChain.chainLength + (polyChain.chainLength === 1 ? " bar" : " bars");
		}
	},
	chainLengthValue: {
		get: function() {
			return '' + polyChain.chainLength;
		},
		set: function(v) {
			polyChain.setChainLength(v);
		}
	},
	LoopRow: createClass({
		constructor: function(channel) {
			var self = this;

			this.channel = channel;
			this.start = 0;
			this.length = PATTERN_STEP_COUNT;
			this.dragging = "";
			this.savedUndo = false;
			this.cells = [ ];
			this.startX = 0;
			this.endX = 0;
			this.defaultOn = true;
			this.changedOn = false;
			// A muted channel has a paler number and paler triggers. The number is two views, one for each state.
			this.muted = false;
			this.mutedOn = false;
			this.unmutedOn = true;
			this.playX = 0;
			this.playOn = false;
			// The boundary the mouse is over in the input layer of the row, or "" when it is over none. The window
			// sets it, and a move while the button is down drags a loop boundary there.
			this.mouseIndex = {
				value: "",
				get: function() {
					return this.value;
				},
				set: function(v) {
					this.value = v;

					if (v !== "") {
						self.updateDrag(+v);
					}
				}
			};
			this.pointerDown = {
				execute: function() {
					self.beginDrag();
				}
			};
			this.pointerUp = {
				execute: function() {
					if (self.dragging === "pending" && self.mouseIndex.value !== "") {
						self.updateDrag(+self.mouseIndex.value);
					}

					self.dragging = "";
				}
			};

			this.refreshCells();
		},
		reset: function(length) {
			this.setLoop(0, clamp(Math.round(+length), 1, PATTERN_STEP_COUNT));
		},
		setLoop: function(start, length) {
			this.start = start;
			this.length = length;
			this.refreshCells();
		},
		setMuted: function(muted) {
			if (muted !== this.muted) {
				this.muted = muted;
				this.mutedOn = muted;
				this.unmutedOn = !muted;
				this.refreshCells();
			}
		},
		// The step of the source pattern that the loop plays at position `position` of the chain.
		sourceStep: function(position) {
			return this.start + (position % this.length);
		},
		get: function() {
			return (this.start + 1) + "-" + this.endBoundary();
		},
		endBoundary: function() {
			return this.start + this.length;
		},
		refreshCells: function() {
			// Boundaries are numbered 0 to PATTERN_STEP_COUNT: boundary b lies before step b, so the loop runs from
			// boundary `start` to boundary `endBoundary()`. The brackets are drawn between the steps at those
			// boundaries (see the row geometry in PolyChain_main.cushy), so every step stays visible.
			var source = polyChain.sourcePattern;
			var fullLength = source ? source.steps : PATTERN_STEP_COUNT;
			var step;
			var inLoop;
			var trigger;
			var accent;

			// The cell images are in the `row` macro in PolyChain_main.cushy: 1 to 3 are a step outside the loop
			// (empty, trigger, accent), 4 to 6 the same inside the loop, and 7 to 10 the triggers and accents of a
			// muted channel, outside and then inside the loop.
			for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
				if (source) {
					inLoop = (step >= this.start && step < this.endBoundary());
					trigger = source.channels[this.channel].triggers[step];
					accent = source.channels[this.channel].accents[step];

					if (!trigger) {
						this.cells[step] = (inLoop ? 4 : 1);
					} else if (this.muted) {
						this.cells[step] = (inLoop ? 9 : 7) + (accent ? 1 : 0);
					} else {
						this.cells[step] = (inLoop ? 5 : 2) + (accent ? 1 : 0);
					}
				} else {
					this.cells[step] = 0;
				}
			}

			this.startX = polyChain.stepX(this.start);
			this.endX = polyChain.stepX(this.endBoundary() - 1) + 16;

			// A loop over the whole captured pattern is the default and is drawn quietly.
			this.changedOn = (this.start !== 0 || this.length !== fullLength);
			this.defaultOn = !this.changedOn;
		},
		setStartBoundary: function(index) {
			var next = clamp(Math.round(+index), 0, this.endBoundary() - 1);

			if (next !== this.start) {
				this.saveLoopUndo();
				this.length = this.endBoundary() - next;
				this.start = next;
				this.refreshCells();
				polyChain.generate();
			}
		},
		setEndBoundary: function(index) {
			var next = clamp(Math.round(+index), this.start + 1, PATTERN_STEP_COUNT);

			if (next !== this.endBoundary()) {
				this.saveLoopUndo();
				this.length = next - this.start;
				this.refreshCells();
				polyChain.generate();
			}
		},
		saveLoopUndo: function() {
			// One undo entry per drag gesture: snapshot on the first change only.
			if (!this.savedUndo) {
				saveUndo("Adjust Channel " + (this.channel + 1) + " Loop", true);
				this.savedUndo = true;
			}
		},
		beginDrag: function() {
			this.dragging = "pending";
			this.savedUndo = false;
		},
		chooseDragTarget: function(index) {
			var startDistance = Math.abs(index - this.start);
			var endDistance = Math.abs(index - this.endBoundary());

			this.dragging = (startDistance <= endDistance) ? "start" : "end";
		},
		updateDrag: function(index) {
			if (!this.dragging || isNaN(index)) {
				return;
			}

			if (this.dragging === "pending") {
				this.chooseDragTarget(index);
			}

			if (this.dragging === "start") {
				this.setStartBoundary(index);
			} else {
				this.setEndBoundary(index);
			}
		}
	})
});

(function() {
	var ch;

	for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
		var previous = polyChain.loopRows[ch];
		var row = new polyChain.LoopRow(ch);

		if (previous) {
			row.setLoop(previous.start, previous.length);
			row.setMuted(!!previous.muted);
		}

		polyChain.loopRows[ch] = row;
	}
})();
