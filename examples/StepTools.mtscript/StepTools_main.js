if (!this.stepTools) {
	stepTools = {
		windowPosition: "",
		windowZOrder: "",
		uiOpen: false,
		channelsChoice: "all",
		layerChoice: "all",
		applyChain: false,
		hasChain: false,
		cells: "[]",
		mutes: "[0,0,0,0,0,0,0,0]",
		patternShown: "true",
		chainShown: "false",
		chainBlocks: "[]",
		chainCells: "[]",
		chainBands: "[]",
		chainMetrics: "[5,1,4,4,5,12,-1]",
		chainMouseY: 0,
		gridLayout: null,
		playLine: "[0,0,0,0,0,0]",
		slowTick: false,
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

Object.assign(stepTools, {
	IDLE_STATUS: "Choose what to change, then press a transform",

	startup: function() {
		stepTools.uiOpen = true;
		stepTools.statusText = stepTools.IDLE_STATUS;
		stepTools.refresh();
	},

	shutdown: function() {
		stepTools.uiOpen = false;
	},

	// Runs on every tick and moves the play line. On every other tick it also redraws the window when the pattern, the
	// preset, the selected channel or the selected pattern has changed. A knob that is turned changes the preset on
	// every tick, and redrawing the window costs much more than moving the line.
	sync: function() {
		var presetId;

		if (!stepTools.uiOpen) {
			return;
		}

		stepTools.slowTick = !stepTools.slowTick;

		if (stepTools.slowTick) {
			presetId = getElementId("preset");

			if (presetId !== stepTools.lastPresetId) {
				// The document changed and it was not one of the transforms (they record the id they leave behind), for
				// example an undo. The status line no longer describes the pattern.
				stepTools.statusText = stepTools.IDLE_STATUS;
			}

			if (presetId !== stepTools.lastPresetId
					|| getElementId("pattern") !== stepTools.lastPatternId
					|| selected("channel") !== stepTools.selRow
					|| selected("pattern") !== stepTools.lastSelPattern) {
				// This moves the play line too.
				stepTools.refresh();
				return;
			}
		}

		stepTools.refreshPlayLine();
	},

	// A press on a row of the grid selects that channel in Microtonic.
	selectChannel: function(channel) {
		select("channel", +channel);
		stepTools.refresh();
	},

	// A press on the chain grid selects the channel of the row under the mouse, in whichever line of blocks it is.
	// `chainMouseY` is how far down the grid the mouse is.
	selectChainChannel: function() {
		var layout = stepTools.gridLayout;
		var y = +stepTools.chainMouseY;
		var line;
		var row;

		if (!layout || isNaN(y)) {
			return;
		}

		for (line = 0; line < layout.lines; ++line) {
			row = Math.floor((y - stepTools.rowsTop(layout, line)) / layout.rowH);

			if (row >= 0 && row < CHANNEL_COUNT) {
				stepTools.selectChannel(CHANNEL_COUNT - 1 - row);
				return;
			}
		}
	},

	patternLetter: function(index) {
		return String.fromCharCode(97 + index);
	},

	rangeLetters: function(first, last) {
		return stepTools.patternLetter(first) + "-" + stepTools.patternLetter(last);
	},

	// The text of an IVG list. A vector view takes its lists as text, not as JavaScript arrays.
	ivgList: function(items) {
		return "[" + items.join(",") + "]";
	},

	// What is on a step of a channel: 0 for nothing, else 1 = a trigger, 2 = accented, 3 = filled, 4 = accented and
	// filled.
	stepState: function(channel, step) {
		return channel.triggers[step] ? (1 + (channel.accents[step] ? 1 : 0) + (channel.fills[step] ? 2 : 0)) : 0;
	},

	// How far step `step` is from the first step of its pattern, in a grid with the steps `layout.pitch` apart and
	// `layout.group` more after every fourth.
	stepX: function(layout, step) {
		return step * layout.pitch + Math.floor(step / 4) * layout.group;
	},

	// The top of the rows of line `line` of the chain grid, under its pattern letters.
	rowsTop: function(layout, line) {
		return layout.top + line * layout.lineH + layout.head;
	},

	// Rebuilds everything the window shows from the document.
	refresh: function() {
		var pattern = getElement("pattern");
		var preset = getElement("preset");
		var current = selected("pattern");
		var range = stepTools.chainRange(preset, current);
		var showChain;
		var parts = [ ];
		var mutes = [ ];
		var ch;
		var step;
		var state;

		for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
			mutes.push(preset.mutes[ch] ? 1 : 0);

			for (step = 0; step < PATTERN_STEP_COUNT; ++step) {
				state = stepTools.stepState(pattern.channels[ch], step);

				if (state) {
					parts.push(stepTools.ivgList([ step, ch, state ]));
				}
			}
		}

		stepTools.cells = stepTools.ivgList(parts);
		stepTools.mutes = stepTools.ivgList(mutes);
		stepTools.selRow = selected("channel");
		stepTools.steps = pattern.steps;

		stepTools.hasChain = (range[0] !== range[1]);

		// The grid shows what the transforms change: the selected pattern, or its whole chain.
		showChain = stepTools.usesChain();
		stepTools.patternShown = showChain ? "false" : "true";
		stepTools.chainShown = showChain ? "true" : "false";

		if (showChain) {
			stepTools.refreshChain(preset, range, current);
		} else {
			// The single grid as StepTools_board.ivg draws it, for the play line: the steps start 32 pixels
			// in, are 20 apart with 4 more after every fourth and 16 wide. The line is 4 pixels under the lowest row.
			stepTools.gridLayout = {
				first: current,
				spans: [ { x: 32, y: 170, steps: pattern.steps } ],
				pitch: 20,
				group: 4,
				cellW: 16,
				thick: 3
			};
		}

		stepTools.patternLabel = "Pattern " + stepTools.patternLetter(current);
		stepTools.chainLabel = stepTools.hasChain
			? ("Chain " + stepTools.rangeLetters(range[0], range[1]))
			: "No chain";

		stepTools.lastPatternId = getElementId("pattern");
		stepTools.lastPresetId = getElementId("preset");
		stepTools.lastSelPattern = current;

		stepTools.refreshPlayLine();
	},

	// Where everything goes in the chain grid, for a chain of `count` patterns. The grid is 376 by 176. Up to four
	// patterns stand in one line, and more wrap into lines of four. Up to three patterns leave room for the channel
	// numbers on the left. All positions are whole pixels, so that the steps stay sharp.
	layoutChain: function(count) {
		var numbers = (count <= 3);
		var perLine = Math.min(count, 4);
		var lines = Math.ceil(count / 4);
		var gap = numbers ? 8 : 10;
		var group = (count <= 2) ? 3 : ((count === 3) ? 2 : 1);
		var leftEdge = numbers ? 32 : 6;
		var room = 370 - leftEdge;
		var pitch = Math.floor((room - (perLine - 1) * gap - perLine * 3 * group) / (PATTERN_STEP_COUNT * perLine));
		var blockW = PATTERN_STEP_COUNT * pitch + 3 * group;
		var head = (lines === 1) ? 14 : 12;
		var rowH = (lines === 1) ? 19 : Math.floor((164 - lines * head - (lines - 1) * 4) / (lines * CHANNEL_COUNT));
		var lineH = head + CHANNEL_COUNT * rowH + 4;
		// High rows have space between the steps of one channel and the next. Low rows have the steps one pixel apart.
		var tall = (rowH >= 16);

		return {
			numbers: numbers,
			perLine: perLine,
			lines: lines,
			gap: gap,
			group: group,
			pitch: pitch,
			blockW: blockW,
			left: leftEdge + Math.floor((room - perLine * blockW - (perLine - 1) * gap) / 2),
			// One line sits a little high, to leave room for the play line under it.
			top: (lines === 1) ? 3 : Math.floor((176 - lines * lineH + 4) / 2),
			head: head,
			rowH: rowH,
			lineH: lineH,
			rowPad: tall ? 2 : 0,
			cellW: pitch - ((pitch >= 8) ? 2 : 1),
			cellH: rowH - (tall ? 4 : 1),
			// The height of the play line.
			thick: tall ? 3 : 2
		};
	},

	// Rebuilds what the chain grid shows: the patterns from range[0] to range[1], each with its played steps.
	refreshChain: function(preset, range, current) {
		var list = stepTools.ivgList;
		var layout = stepTools.layoutChain(range[1] - range[0] + 1);
		var selRow = stepTools.selRow;
		// Low rows have no space between them, so the band of the selected channel starts one pixel higher there.
		var grow = layout.rowPad ? 0 : 1;
		var blocks = [ ];
		var cells = [ ];
		var bands = [ ];
		var spans = [ ];
		var i;
		var ch;
		var step;
		var state;

		for (i = range[0]; i <= range[1]; ++i) {
			var index = i - range[0];
			var pattern = preset.patterns[i];
			var steps = pattern.steps;
			var width = stepTools.stepX(layout, steps - 1) + layout.cellW;
			var x = layout.left + (index % layout.perLine) * (layout.blockW + layout.gap);
			var y = stepTools.rowsTop(layout, Math.floor(index / layout.perLine));

			blocks.push(list([ x, y + layout.rowPad, steps, stepTools.patternLetter(i), (i === current) ? 1 : 0 ]));

			// For the play line, which goes under the lowest row.
			spans.push({
				x: x,
				y: y + layout.rowPad + (CHANNEL_COUNT - 1) * layout.rowH + layout.cellH + layout.thick,
				steps: steps
			});

			if (!layout.numbers) {
				bands.push(list([ x - 3, y + (CHANNEL_COUNT - 1 - selRow) * layout.rowH - grow, width + 6, layout.rowH + grow ]));
			}

			for (ch = 0; ch < CHANNEL_COUNT; ++ch) {
				for (step = 0; step < steps; ++step) {
					state = stepTools.stepState(pattern.channels[ch], step);

					if (state) {
						cells.push(list([ x + stepTools.stepX(layout, step),
								y + (CHANNEL_COUNT - 1 - ch) * layout.rowH + layout.rowPad, ch, state ]));
					}
				}
			}
		}

		if (layout.numbers) {
			bands.push(list([ 4, stepTools.rowsTop(layout, 0) + (CHANNEL_COUNT - 1 - selRow) * layout.rowH, 368,
					layout.rowH ]));
		}

		layout.first = range[0];
		layout.spans = spans;

		stepTools.gridLayout = layout;
		stepTools.chainMetrics = list([ layout.pitch, layout.group, layout.cellW, layout.cellH, layout.rowH,
				layout.head, layout.numbers ? (stepTools.rowsTop(layout, 0) + layout.rowPad) : -1 ]);
		stepTools.chainBlocks = list(blocks);
		stepTools.chainCells = list(cells);
		stepTools.chainBands = list(bands);
	},

	// Places the play line under the pattern that plays, with its marker under the step that plays:
	// [x, y, width, x of the marker, width of the marker, height]. The line is as long as the played steps of the
	// pattern and the marker as wide as a step. All 0 when nothing plays or the shown grid lacks the pattern that plays.
	// `gridLayout.spans` says where the patterns of the shown grid are, from pattern `gridLayout.first` on.
	refreshPlayLine: function() {
		var layout = stepTools.gridLayout;
		var visuals = getElement("visuals");
		var span = (layout && visuals.isPlaying) ? layout.spans[visuals.currentPattern - layout.first] : undefined;
		var last;

		if (!span) {
			stepTools.playLine = "[0,0,0,0,0,0]";
			return;
		}

		last = span.steps - 1;

		stepTools.playLine = stepTools.ivgList([ span.x, span.y,
				stepTools.stepX(layout, last) + layout.cellW,
				span.x + stepTools.stepX(layout, Math.min(visuals.currentStep, last)), layout.cellW, layout.thick ]);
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
		return stepTools.applyChain && stepTools.hasChain;
	},

	// The patterns a transform changes: the selected one, or its whole chain, in playing order.
	targetPatterns: function(preset) {
		var current = selected("pattern");
		var list = [ ];
		var range;
		var i;

		if (!stepTools.usesChain()) {
			return [ current ];
		}

		range = stepTools.chainRange(preset, current);

		for (i = range[0]; i <= range[1]; ++i) {
			list.push(i);
		}

		return list;
	},

	usePattern: {
		execute: function() {
			stepTools.applyChain = false;
			stepTools.refresh();
		},
		checked: function() {
			return !stepTools.usesChain();
		}
	},

	useChain: {
		execute: function() {
			stepTools.applyChain = stepTools.hasChain;
			stepTools.refresh();
		},
		checked: function() {
			return stepTools.usesChain();
		},
		enabled: function() {
			return stepTools.hasChain;
		}
	},

	// The channels a transform changes, from the Channels row.
	scopeChannels: function() {
		var choice = stepTools.channelsChoice;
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
		switch (stepTools.layerChoice) {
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
	describe: function(done, channels, layers, patterns) {
		var parts = [ ];
		var choice = stepTools.channelsChoice;

		if (choice === "selected") {
			parts.push("channel " + (channels[0] + 1));
		} else if (choice === "unmuted") {
			parts.push(channels.length + (channels.length === 1 ? " unmuted channel" : " unmuted channels"));
		} else {
			parts.push("all channels");
		}

		parts.push(layers.length === 1 ? layers[0] : "all layers");

		parts.push(patterns.length > 1
			? ("chain " + stepTools.rangeLetters(patterns[0], patterns[patterns.length - 1]))
			: ("pattern " + stepTools.patternLetter(patterns[0])));

		return done + ": " + parts.join(", ");
	},

	// Runs `change(patterns, channels, layers)` on the target patterns as one undo step, then writes the preset back.
	// When `change` returns false, nothing has changed and there is no undo step.
	transform: function(undoLabel, done, change) {
		var preset = getElement("preset");
		var patterns = stepTools.targetPatterns(preset);
		var channels = stepTools.scopeChannels();
		var layers = stepTools.scopeLayers();

		if (change(preset.patterns.slice(patterns[0], patterns[patterns.length - 1] + 1), channels, layers) === false) {
			stepTools.statusText = stepTools.describe("Nothing changed", channels, layers, patterns);
			return;
		}

		saveUndo(undoLabel);
		preset.modified = true;
		setElement("preset", preset);

		stepTools.refresh();
		stepTools.statusText = stepTools.describe(done, channels, layers, patterns);
	},

	// A transform that rearranges the steps of one lane (the on/off values of one layer of one channel). `mapLane`
	// takes the steps that are played and returns as many. A chain is one long lane: the played steps of its patterns
	// are joined, mapped once and split up again, so steps can move from one pattern to another.
	transformLanes: function(undoLabel, done, mapLane) {
		stepTools.transform(undoLabel, done, function(patterns, channels, layers) {
			var ci;
			var li;

			for (ci = 0; ci < channels.length; ++ci) {
				for (li = 0; li < layers.length; ++li) {
					stepTools.mapPlayedSteps(patterns, channels[ci], layers[li], mapLane);
				}
			}
		});
	},

	// The played steps of one layer of a channel, joined over `patterns`.
	playedSteps: function(patterns, channelIndex, layer) {
		var joined = [ ];
		var i;

		for (i = 0; i < patterns.length; ++i) {
			joined = joined.concat(patterns[i].channels[channelIndex][layer].slice(0, patterns[i].steps));
		}

		return joined;
	},

	// Runs `mapLane` on the played steps of `patterns`, joined. The steps past the length of each pattern are not
	// played, and they are left as they are.
	mapPlayedSteps: function(patterns, channelIndex, layer, mapLane) {
		var joined = mapLane(stepTools.playedSteps(patterns, channelIndex, layer));
		var offset = 0;
		var i;

		for (i = 0; i < patterns.length; ++i) {
			var channel = patterns[i].channels[channelIndex];
			var steps = patterns[i].steps;

			channel[layer] = joined.slice(offset, offset + steps).concat(channel[layer].slice(steps));
			offset += steps;
		}
	},

	reverse: {
		execute: function() {
			stepTools.transformLanes("Reverse", "Reversed", function(lane) {
				return lane.slice().reverse();
			});
		}
	},

	rotl: {
		execute: function() {
			stepTools.transformLanes("Rotate Left", "Rotated left", function(lane) {
				return lane.slice(1).concat([ lane[0] ]);
			});
		}
	},

	rotr: {
		execute: function() {
			stepTools.transformLanes("Rotate Right", "Rotated right", function(lane) {
				return [ lane[lane.length - 1] ].concat(lane.slice(0, lane.length - 1));
			});
		}
	},

	invert: {
		execute: function() {
			stepTools.transformLanes("Invert", "Inverted", function(lane) {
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
			stepTools.transformLanes("Every 2nd", "Kept every 2nd step", function(lane) {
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
			stepTools.transformLanes("Double Time", "Doubled the time", function(lane) {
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
			stepTools.transformLanes("Half Time", "Halved the time", function(lane) {
				var out = [ ];
				var i;

				for (i = 0; i < lane.length; ++i) {
					out.push((i % 2 === 0) ? lane[i / 2] : false);
				}

				return out;
			});
		}
	},

	// Makes a variation of what is there, separately in each channel. With the triggers or all layers chosen, it swaps
	// parts of the played steps at random, and with all layers the trigger, accent and fill of a step move together. With
	// only the accents or the fills chosen, it shuffles them, or deals new ones if no channel has any that can move. Tries
	// until something that can be heard has changed.
	alter: {
		execute: function() {
			stepTools.transform("Alter", "Altered", function(patterns, channels, layers) {
				var amount = (channels.length === 1) ? 1 / 2 : 1 / 3;
				var marksOnly = (layers.length === 1 && layers[0] !== "triggers");
				var deals = marksOnly && !stepTools.canShuffle(patterns, channels, layers[0]);
				var changed = false;
				var tries;
				var ci;

				for (tries = 0; tries < 32 && !changed; ++tries) {
					if (deals) {
						changed = stepTools.dealMarks(patterns, channels, layers[0]);
						continue;
					}

					for (ci = 0; ci < channels.length; ++ci) {
						changed = (marksOnly
							? stepTools.shuffleMarks(patterns, channels[ci], layers[0])
							: stepTools.alterChannel(patterns, channels[ci], layers, amount)) || changed;
					}
				}

				return changed;
			});
		}
	},

	// The played steps that have a trigger, as a list of { lane, step }, where `lane` is the accents or the fills. An
	// accent or a fill on any other step cannot be heard, so those are left as they are.
	triggeredSteps: function(patterns, channels, layer) {
		var found = [ ];
		var i;
		var ci;
		var step;

		for (ci = 0; ci < channels.length; ++ci) {
			for (i = 0; i < patterns.length; ++i) {
				var channel = patterns[i].channels[channels[ci]];

				for (step = 0; step < patterns[i].steps; ++step) {
					if (channel.triggers[step]) {
						found.push({ lane: channel[layer], step: step });
					}
				}
			}
		}

		return found;
	},

	// The accents or fills on `places` (see `triggeredSteps`), as a list of booleans.
	getMarks: function(places) {
		var marks = [ ];
		var i;

		for (i = 0; i < places.length; ++i) {
			marks.push(places[i].lane[places[i].step]);
		}

		return marks;
	},

	// Writes `marks` to `places`. Returns whether any of them is new.
	setMarks: function(places, marks) {
		var changed = false;
		var i;

		for (i = 0; i < places.length; ++i) {
			changed = changed || places[i].lane[places[i].step] !== marks[i];
			places[i].lane[places[i].step] = marks[i];
		}

		return changed;
	},

	// Whether a shuffle can change anything: some channel has triggers both with and without an accent or a fill.
	canShuffle: function(patterns, channels, layer) {
		var ci;
		var i;

		for (ci = 0; ci < channels.length; ++ci) {
			var marks = stepTools.getMarks(stepTools.triggeredSteps(patterns, [ channels[ci] ], layer));

			for (i = 1; i < marks.length; ++i) {
				if (marks[i] !== marks[0]) {
					return true;
				}
			}
		}

		return false;
	},

	// Shuffles the accents or the fills of one channel over its triggers, so it keeps as many as it had. Returns whether
	// any of them moved.
	shuffleMarks: function(patterns, channelIndex, layer) {
		var places = stepTools.triggeredSteps(patterns, [ channelIndex ], layer);
		var marks = stepTools.getMarks(places);

		stepTools.shuffle(marks);

		return stepTools.setMarks(places, marks);
	},

	// Gives a random one in four of the triggers of all the channels an accent, or one in eight a fill, but at least one,
	// and takes away the others. A single trigger is switched instead. Returns whether anything changed.
	dealMarks: function(patterns, channels, layer) {
		var places = stepTools.triggeredSteps(patterns, channels, layer);
		var count = Math.max(1, Math.round(places.length / (layer === "fills" ? 8 : 4)));
		var marks = [ ];
		var i;

		if (places.length === 1 && stepTools.getMarks(places)[0]) {
			count = 0;
		}

		for (i = 0; i < places.length; ++i) {
			marks.push(i < count);
		}

		stepTools.shuffle(marks);

		return stepTools.setMarks(places, marks);
	},

	// Puts the items of `list` in a random order.
	shuffle: function(list) {
		var i;

		for (i = list.length - 1; i > 0; --i) {
			var other = Math.floor(random.uniform() * (i + 1));
			var item = list[i];

			list[i] = list[other];
			list[other] = item;
		}
	},

	// Alters one channel. Returns false, and leaves the channel alone, when the result would sound the same.
	alterChannel: function(patterns, channelIndex, layers, amount) {
		var length = stepTools.playedSteps(patterns, channelIndex, "triggers").length;
		var order = stepTools.alteredOrder(length, amount);
		var before = stepTools.audibleSteps(patterns, channelIndex, layers, null);
		var after = stepTools.audibleSteps(patterns, channelIndex, layers, order);
		var li;

		if (before === after) {
			return false;
		}

		for (li = 0; li < layers.length; ++li) {
			stepTools.mapPlayedSteps(patterns, channelIndex, layers[li], function(lane) {
				return stepTools.reorder(lane, order);
			});
		}

		return true;
	},

	// The step numbers 0 to length - 1 with some blocks swapped with the block before them: first the two halves, then
	// blocks of half that size and so on down to single steps. Each size is half as likely to be swapped as the one
	// before.
	alteredOrder: function(length, amount) {
		var order = [ ];
		var chance = amount;
		var size;
		var first;
		var i;

		for (i = 0; i < length; ++i) {
			order.push(i);
		}

		for (size = Math.floor(length / 2); size >= 1; size = Math.floor(size / 2)) {
			chance /= 2;

			for (first = size; first + size <= length; first += size * 2) {
				if (random.uniform() < chance) {
					for (i = first; i < first + size; ++i) {
						var step = order[i];

						order[i] = order[i - size];
						order[i - size] = step;
					}
				}
			}
		}

		return order;
	},

	reorder: function(lane, order) {
		var out = [ ];
		var i;

		for (i = 0; i < order.length; ++i) {
			out.push(lane[order[i]]);
		}

		return out;
	},

	// What the played steps of a channel sound like, as a string with one digit for each step. The lanes of `layers` are
	// put in `order` first (null to leave them as they are). An accent or a fill counts only together with a trigger.
	audibleSteps: function(patterns, channelIndex, layers, order) {
		var lanes = {
			triggers: stepTools.playedSteps(patterns, channelIndex, "triggers"),
			accents: stepTools.playedSteps(patterns, channelIndex, "accents"),
			fills: stepTools.playedSteps(patterns, channelIndex, "fills")
		};
		var out = "";
		var i;

		if (order) {
			for (i = 0; i < layers.length; ++i) {
				lanes[layers[i]] = stepTools.reorder(lanes[layers[i]], order);
			}
		}

		for (i = 0; i < lanes.triggers.length; ++i) {
			out += lanes.triggers[i] ? (1 + (lanes.accents[i] ? 1 : 0) + (lanes.fills[i] ? 2 : 0)) : 0;
		}

		return out;
	}
});
