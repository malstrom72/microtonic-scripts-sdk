if (!this.patternTransformer) {
	patternTransformer = {
		windowPosition: "",
		windowZOrder: "",
		uiOpen: false,
		channelsChoice: "all",
		layerChoice: "all",
		applyChain: false,
		hasChain: false,
		cells: "[]",
		selRow: 0,
		steps: 16,
		patternLabel: "",
		chainLabel: "",
		statusText: "",
		lastPatternId: -1,
		lastPresetId: -1,
		lastSelPattern: -1
	};
}

Object.assign(patternTransformer, {
	IDLE_STATUS: "Choose what to change, then press a transform",

	startup: function() {
		patternTransformer.uiOpen = true;
		patternTransformer.statusText = patternTransformer.IDLE_STATUS;
		patternTransformer.refresh();
	},

	shutdown: function() {
		patternTransformer.uiOpen = false;
	},

	// Runs on every tick. Redraws the window when the pattern, the preset, the selected channel or the selected
	// pattern has changed.
	sync: function() {
		if (!patternTransformer.uiOpen) {
			return;
		}

		var presetId = getElementId("preset");

		if (presetId !== patternTransformer.lastPresetId) {
			// The document changed and it was not one of the transforms (they record the id they leave behind), for
			// example an undo. The status line no longer describes the pattern.
			patternTransformer.statusText = patternTransformer.IDLE_STATUS;
		}

		if (presetId !== patternTransformer.lastPresetId
				|| getElementId("pattern") !== patternTransformer.lastPatternId
				|| selected("channel") !== patternTransformer.selRow
				|| selected("pattern") !== patternTransformer.lastSelPattern) {
			patternTransformer.refresh();
		}
	},

	patternLetter: function(index) {
		return String.fromCharCode(97 + index);
	},

	rangeLetters: function(first, last) {
		return patternTransformer.patternLetter(first) + "-" + patternTransformer.patternLetter(last);
	},

	// Rebuilds everything the window shows from the document.
	refresh: function() {
		var pattern = getElement("pattern");
		var preset = getElement("preset");
		var current = selected("pattern");
		var range = patternTransformer.chainRange(preset, current);
		var parts = [ ];
		var ch;
		var step;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			var triggers = pattern.channels[ch].triggers;
			var accents = pattern.channels[ch].accents;
			var fills = pattern.channels[ch].fills;

			for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
				if (triggers[step]) {
					parts.push("[" + step + "," + ch + "," + (1 + (accents[step] ? 1 : 0) + (fills[step] ? 2 : 0)) + "]");
				}
			}
		}

		// The grid's vector view takes the cells as the text of an IVG array, not as a JavaScript array.
		patternTransformer.cells = "[" + parts.join(",") + "]";
		patternTransformer.selRow = selected("channel");
		patternTransformer.steps = pattern.steps;

		patternTransformer.hasChain = (range[0] !== range[1]);
		patternTransformer.patternLabel = "Pattern " + patternTransformer.patternLetter(current);
		patternTransformer.chainLabel = patternTransformer.hasChain
			? ("Chain " + patternTransformer.rangeLetters(range[0], range[1]))
			: "No chain";

		patternTransformer.lastPatternId = getElementId("pattern");
		patternTransformer.lastPresetId = getElementId("preset");
		patternTransformer.lastSelPattern = current;
	},

	// The chain that pattern `index` belongs to: the longest run of patterns around it that are chained together.
	// (`chained` on a pattern means that it plays on into the next one.) Returns [first, last].
	chainRange: function(preset, index) {
		var patterns = preset.patterns;
		var first = index;
		var last = index;

		while (first > 0 && patterns[first - 1].chained) {
			--first;
		}

		while (last < PATTERN_COUNT - 1 && patterns[last].chained) {
			++last;
		}

		return [ first, last ];
	},

	// Whether the transforms work on the whole chain. `applyChain` is what the user chose, and it is kept while a pattern
	// without a chain is selected, so that the choice is back when a chained pattern is selected again.
	usesChain: function() {
		return patternTransformer.applyChain && patternTransformer.hasChain;
	},

	// The patterns a transform changes: the selected one, or its whole chain, in playing order.
	targetPatterns: function(preset) {
		var current = selected("pattern");
		var list = [ ];
		var range;
		var i;

		if (!patternTransformer.usesChain()) {
			return [ current ];
		}

		range = patternTransformer.chainRange(preset, current);

		for (i = range[0]; i <= range[1]; ++i) {
			list.push(i);
		}

		return list;
	},

	usePattern: {
		execute: function() {
			patternTransformer.applyChain = false;
		},
		checked: function() {
			return !patternTransformer.usesChain();
		}
	},

	useChain: {
		execute: function() {
			patternTransformer.applyChain = patternTransformer.hasChain;
		},
		checked: function() {
			return patternTransformer.usesChain();
		},
		enabled: function() {
			return patternTransformer.hasChain;
		}
	},

	// The channels a transform changes, from the Channels row.
	scopeChannels: function() {
		var choice = patternTransformer.channelsChoice;
		var list = [ ];
		var mutes;
		var ch;

		if (choice === "selected") {
			return [ selected("channel") ];
		}

		mutes = (choice === "unmuted") ? getElement("preset").mutes : null;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			if (!mutes || !mutes[ch]) {
				list.push(ch);
			}
		}

		return list;
	},

	// The step layers a transform changes, from the Layers row.
	scopeLayers: function() {
		switch (patternTransformer.layerChoice) {
		case "trig":
			return [ "triggers" ];
		case "acc":
			return [ "accents" ];
		case "fill":
			return [ "fills" ];
		default:
			return [ "triggers", "accents", "fills" ];
		}
	},

	// The status line after a transform, for example "Rotated right: channel 1, all layers, chain a-b".
	// `layers` is left out for a transform that does not follow the Layers row.
	describe: function(done, channels, layers, patterns) {
		var parts = [ ];
		var choice = patternTransformer.channelsChoice;

		if (choice === "selected") {
			parts.push("channel " + (channels[0] + 1));
		} else if (choice === "unmuted") {
			parts.push(channels.length + (channels.length === 1 ? " unmuted channel" : " unmuted channels"));
		} else {
			parts.push("all channels");
		}

		if (layers) {
			parts.push(layers.length === 1 ? layers[0] : "all layers");
		}

		parts.push(patterns.length > 1
			? ("chain " + patternTransformer.rangeLetters(patterns[0], patterns[patterns.length - 1]))
			: ("pattern " + patternTransformer.patternLetter(patterns[0])));

		return done + ": " + parts.join(", ");
	},

	// Runs `change(patterns, channels, layers)` on the target patterns as one undo step, then writes the preset back.
	// `useLayers` tells whether the transform follows the Layers row.
	transform: function(undoLabel, done, useLayers, change) {
		saveUndo(undoLabel);

		var preset = getElement("preset");
		var patterns = patternTransformer.targetPatterns(preset);
		var channels = patternTransformer.scopeChannels();
		var layers = useLayers ? patternTransformer.scopeLayers() : null;

		change(preset.patterns.slice(patterns[0], patterns[patterns.length - 1] + 1), channels, layers);

		preset.modified = true;
		setElement("preset", preset);

		patternTransformer.refresh();
		patternTransformer.statusText = patternTransformer.describe(done, channels, layers, patterns);
	},

	// A transform that rearranges the steps of one lane (the on/off values of one layer of one channel). `mapLane`
	// takes the steps that are played and returns as many. A chain is one long lane: the played steps of its patterns
	// are joined, mapped once and split up again, so steps can move from one pattern to another.
	transformLanes: function(undoLabel, done, mapLane) {
		patternTransformer.transform(undoLabel, done, true, function(patterns, channels, layers) {
			var ci;
			var li;

			for (ci = 0; ci < channels.length; ++ci) {
				for (li = 0; li < layers.length; ++li) {
					patternTransformer.mapPlayedSteps(patterns, channels[ci], layers[li], mapLane);
				}
			}
		});
	},

	// Runs `mapLane` on the played steps of `patterns`, joined. The steps past the length of each pattern are not
	// played, and they are left as they are.
	mapPlayedSteps: function(patterns, channelIndex, layer, mapLane) {
		var joined = [ ];
		var offset = 0;
		var i;

		for (i = 0; i < patterns.length; ++i) {
			joined = joined.concat(patterns[i].channels[channelIndex][layer].slice(0, patterns[i].steps));
		}

		joined = mapLane(joined);

		for (i = 0; i < patterns.length; ++i) {
			var channel = patterns[i].channels[channelIndex];
			var steps = patterns[i].steps;

			channel[layer] = joined.slice(offset, offset + steps).concat(channel[layer].slice(steps));
			offset += steps;
		}
	},

	reverse: {
		execute: function() {
			patternTransformer.transformLanes("Reverse", "Reversed", function(lane) {
				return lane.slice().reverse();
			});
		}
	},

	rotl: {
		execute: function() {
			patternTransformer.transformLanes("Rotate Left", "Rotated left", function(lane) {
				return lane.slice(1).concat([ lane[0] ]);
			});
		}
	},

	rotr: {
		execute: function() {
			patternTransformer.transformLanes("Rotate Right", "Rotated right", function(lane) {
				return [ lane[lane.length - 1] ].concat(lane.slice(0, lane.length - 1));
			});
		}
	},

	invert: {
		execute: function() {
			patternTransformer.transformLanes("Invert", "Inverted", function(lane) {
				var out = [ ];
				var i;

				for (i = 0; i < lane.length; ++i) {
					out.push(!lane[i]);
				}

				return out;
			});
		}
	},

	thin: {
		execute: function() {
			patternTransformer.transformLanes("Every 2nd", "Kept every 2nd step", function(lane) {
				var out = [ ];
				var i;

				for (i = 0; i < lane.length; ++i) {
					out.push((i % 2 === 0) ? lane[i] : false);
				}

				return out;
			});
		}
	},

	doubleTime: {
		execute: function() {
			patternTransformer.transformLanes("Double Time", "Doubled the time", function(lane) {
				var out = [ ];
				var i;

				for (i = 0; i < lane.length; ++i) {
					out.push(lane[(i * 2) % lane.length]);
				}

				return out;
			});
		}
	},

	half: {
		execute: function() {
			patternTransformer.transformLanes("Half Time", "Halved the time", function(lane) {
				var out = [ ];
				var i;

				for (i = 0; i < lane.length; ++i) {
					out.push((i % 2 === 0) ? lane[i / 2] : false);
				}

				return out;
			});
		}
	},

	// Switches the accent of about one trigger in four, among the steps that are played. It does not follow the Layers
	// row.
	humanize: {
		execute: function() {
			patternTransformer.transform("Humanize", "Humanized the accents", false, function(patterns, channels) {
				var i;
				var ci;
				var step;

				for (i = 0; i < patterns.length; ++i) {
					for (ci = 0; ci < channels.length; ++ci) {
						var triggers = patterns[i].channels[channels[ci]].triggers;
						var accents = patterns[i].channels[channels[ci]].accents;

						for (step = 0; step < patterns[i].steps; ++step) {
							if (triggers[step] && random.uniform() < 0.28) {
								accents[step] = !accents[step];
							}
						}
					}
				}
			});
		}
	}
});
