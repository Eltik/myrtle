import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

/**
 * The per-operator build card in the DPS and HPS calculators.
 *
 * Skill, module and potential names come from the game data and are rendered
 * as-is. The Elite (`E0`), skill (`S1`), module level (`L2`) and mastery
 * (`M3`) designators are the game's own and stay literal in the JSX.
 */
export const namespace = "tools";

export const messages = {
    "calc.instance.detailFailed": {
        text: "Couldn't load this operator's skills, modules and potentials.",
        description: "Shown in a calculator operator card when the operator's detail failed to load; the skill and module buttons then show S1/M1 placeholders. A retry button follows.",
    },
    "calc.instance.hideCurve": {
        text: "Hide curve",
        description: "Accessible name and tooltip of the eye button, which removes this operator's line from the chart.",
    },
    "calc.instance.showCurve": {
        text: "Show curve",
        description: "Accessible name and tooltip of the eye button when the operator's line is currently hidden.",
    },
    "calc.instance.moveUp": {
        text: "Move up",
        description: "Accessible name and tooltip of the button that moves this card one place earlier in the list.",
    },
    "calc.instance.moveDown": {
        text: "Move down",
        description: "Accessible name and tooltip of the button that moves this card one place later in the list.",
    },
    "calc.instance.duplicate": {
        text: "Duplicate",
        description: "Accessible name and tooltip of the button that adds a second copy of this operator with the same build.",
    },
    "calc.instance.expand": {
        text: "Expand",
        description: "Accessible name and tooltip of the button that opens a collapsed card.",
    },
    "calc.instance.collapse": {
        text: "Collapse",
        description: "Accessible name and tooltip of the button that folds the card down to its header.",
    },
    "calc.instance.remove": {
        text: "Remove",
        description: "Accessible name and tooltip of the button that deletes this operator from the calculator.",
    },
    "calc.instance.level": {
        text: "Level",
        description: "Used in 4 places: (1) Label beside the slider that sets the operator's level. (2) Row label in an expanded plan card, above the current and target promotion and level. (3) Sort option: highest promotion and level in the player's roster first. (4) Label over the operator level slider.",
    },
    "calc.instance.potential": {
        text: "Potential",
        description: "Used in 3 places: (1) Label over the row of potential-rank buttons. 'Potential' is the game's own progression system. (2) Label of the supporters' potential selector. (3) Label over the potential choice (1 to 6).",
    },
    "calc.instance.potentialAria": {
        text: "Potential {rank}",
        description: "Accessible name of one potential button; {rank} is 1-6.",
    },
    "calc.instance.skill": {
        text: "Skill",
        description: "Label over the row of buttons picking which of the operator's skills to simulate.",
    },
    "calc.instance.skillFallback": {
        text: "Skill {index}",
        description: "Used in 2 places: (1) Stands in for a skill's name when the game data has none; {index} is the skill's 1-based slot. (2) Which part of a supporter the buff comes from: one of its skills, by number.",
    },
    "calc.instance.useSkill": {
        text: "Use {skill}",
        description: "Accessible name of a skill button. {skill} is the skill's own name from the game data.",
    },
    "calc.instance.skillLevel": {
        text: "Skill level",
        description: "Used in 3 places: (1) Label over the row of skill-level and mastery chips. (2) Label over the shared skill level buttons (1 to 7). (3) Label over the skill level slider. Levels go 1 to 7, then M1 to M3 (masteries).",
    },
    "calc.instance.rankHint.e1": {
        text: "Promote to E1 for skill levels 5-7, E2 for masteries.",
        description: "Note under the skill-level chips at Elite 0. 'E1'/'E2' are the game's Elite promotions and 'masteries' its skill-mastery ranks.",
    },
    "calc.instance.rankHint.e2": {
        text: "Promote to E2 to unlock masteries.",
        description: "Note under the skill-level chips at Elite 1, where only masteries remain locked.",
    },
    "calc.instance.module": {
        text: "Module",
        description:
            "Used in 5 places: (1) Label over the row of module buttons. 'Module' is the game's own equipment system. (2) Shown in place of a module's designator (letters such as X or Y) when the game data carries none. (3) Column heading of the ranking table. (4) Label of the supporters' module level selector. (5) Label over the module choice in the seat editor.",
    },
    "calc.instance.moduleFallbackTooltip": {
        text: "Module {index}",
        description: "Tooltip on a module button when the game data carries no name for it; {index} is the engine's own module number.",
    },
    "calc.instance.moduleLevel": {
        text: "Module level",
        description: "Label over the row of module-level buttons (L1-L3).",
    },
    "calc.instance.trust": {
        text: "Trust",
        description: "Label beside the slider that sets trust. 'Trust' is the game's own affinity stat.",
    },
    "calc.instance.conditionals": {
        text: "Conditionals",
        description: "Label over the switches for an operator's conditional damage bonuses (trait, talent, skill and module riders that only apply in some situations).",
    },
    "calc.instance.externalBuffs": {
        text: "This card's own buffs",
        description: "Toggle heading for the section holding buffs that apply to THIS operator only, on top of the page's team buffs.",
    },
    "calc.instance.externalBuffs.count": {
        text: "{count, plural, one {# set} other {# set}}",
        description: "Small badge beside the card's own-buffs heading: how many buff fields are set away from their default.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
