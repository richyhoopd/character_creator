import type { SpellBlock } from '../../shared/content';

/**
 * Who each spell affects, read from its full text: the source has no field for it. `many` includes areas,
 * `one` is one creature, object or place, `self` is only the caster. A spell that is not here has range self
 * and affects only the caster.
 */
export const SPELL_TARGETS: Record<string, SpellBlock['target']> = {
  'shadowdark:16XuBF2xjUnoepyp': 'one', // Acid Arrow
  'shadowdark:dBBfp7KpHXBcSEjg': 'one', // Alarm
  'shadowdark:cjMeJWmom6jpB2JA': 'one', // Anathema
  'shadowdark:M702ErO4KOtMJzsK': 'one', // Animate Dead
  'shadowdark:DIqnzk2352ycs9e6': 'many', // Antimagic Shell
  'shadowdark:CAVHqukh4EsioLQI': 'one', // Arcane Eye
  'shadowdark:TDfCS0FVOPCogm4A': 'many', // Beguile
  'shadowdark:IaY71lOkmpEJpUSi': 'one', // Bless
  'shadowdark:ItoZZ0nli29N5d7G': 'one', // Blind/Deafen
  'shadowdark:bBpkTU6jTEg75Xpg': 'many', // Bogboil
  'shadowdark:IKeJTVUWWMWy9Rvp': 'one', // Broomstick
  'shadowdark:ItN82uLU3PhJFLNm': 'many', // Burning Hands
  'shadowdark:y1nnbCGFwg31zZHk': 'one', // Cacklerot
  'shadowdark:OcB5595AAIzchHfl': 'one', // Cast Out
  'shadowdark:TEPKpwnZcxSQt0tj': 'one', // Cauldron
  'shadowdark:0VCMisYBNpLkx28M': 'one', // Charm Person
  'shadowdark:9MlXio0rabdfEgIr': 'one', // Charm Person
  'shadowdark:2v8sc7cnMSzpECyi': 'one', // Cleansing Weapon
  'shadowdark:ssnOQiOeqkdVPHn3': 'many', // Cloud Kill
  'shadowdark:KiQcQ3BlmlSpRi5s': 'one', // Command
  'shadowdark:tUUeGZQvWQMRmOVE': 'one', // Confusion
  'shadowdark:0Gp5pSzPcelJVp3T': 'one', // Control Water
  'shadowdark:TKDuwFu1hP2lX549': 'one', // Control Water
  'shadowdark:uNxbpd7fENzDUxfd': 'one', // Create Undead
  'shadowdark:N9NvonT0RL6PyiiV': 'one', // Cure Wounds
  'shadowdark:QE2CBnD3Vegkn5cR': 'one', // Curse
  'shadowdark:Rt1sdRbZ43mfec1t': 'self', // Detect Magic
  'shadowdark:XBt4wA37ypUiXkp6': 'one', // Detect Thoughts
  'shadowdark:UWGzL8qsentdrvar': 'many', // Dimension Door
  'shadowdark:gxSxaMo8eh8mLYYH': 'many', // Dimension Door
  'shadowdark:pgK3RSSsg6CrReDr': 'one', // Disintegrate
  'shadowdark:6N33hyLWYZCRgkeX': 'one', // Dispel Magic
  'shadowdark:RQGpRHGd04HiuI2Q': 'many', // Dominion
  'shadowdark:UM8jX1AsGm1FQVs2': 'many', // Dreamwalk
  'shadowdark:4VD0Q8x9Lw0VpbaH': 'one', // Enfeeble
  'shadowdark:jGBrG0nNtz3a0pVu': 'one', // Evoke Rage
  'shadowdark:YPS5BHJdHe3rDIWE': 'one', // Eyebite
  'shadowdark:1kZcu5aIUsIUbJzM': 'one', // Fabricate
  'shadowdark:KQ3l8nmg6WShKdMj': 'one', // Fate
  'shadowdark:d95yPyWc4MoHvRSc': 'one', // Finger of Death
  'shadowdark:j2gvzfnMGQwxqgGg': 'many', // Fireball
  'shadowdark:oeJmT9gfvZ5Ha19w': 'one', // Fixed Object
  'shadowdark:DnPIdKsSRUj623pi': 'one', // Flame Strike
  'shadowdark:3nOduBggYvyIPykI': 'one', // Floating Disk
  'shadowdark:07syJLlt7uUSQgct': 'many', // Fog
  'shadowdark:MLC3FZLhUafLk4Pt': 'many', // Frog Rain
  'shadowdark:eaQU9WEyceXc5WVS': 'one', // Glassbones
  'shadowdark:IDKMzqjvNbBvWcES': 'one', // Hallucinate
  'shadowdark:u8WU3mY6O498LDsQ': 'one', // Heal
  'shadowdark:Z8NfrRd9udGR3ClT': 'one', // Hold Monster
  'shadowdark:9gjMszk1mGwEcSo6': 'one', // Hold Person
  'shadowdark:q600IZtPTAgkz6vB': 'one', // Hold Portal
  'shadowdark:55VYMMlUp2BhYyeR': 'one', // Holy Weapon
  'shadowdark:r8c7cKBH7C2ZeKCF': 'many', // Howl
  'shadowdark:Udd1so1LKvek6Z3P': 'one', // Hypnotize
  'shadowdark:oWLFhPwhdJKAJAmP': 'many', // Illusion
  'shadowdark:PZ0qPp6lG9SVMoAr': 'one', // Invisibility
  'shadowdark:eKnWZ0LDw93oEqFt': 'one', // Invisibility
  'shadowdark:k8rxMuOr28JyTeuH': 'one', // Judgment
  'shadowdark:SHQa9bCk8v8wQweV': 'one', // Knock
  'shadowdark:qwNa8DeMPxSofiML': 'one', // Lay to Rest
  'shadowdark:N4v17mtxJlVBbgpn': 'one', // Light
  'shadowdark:WCWsRH7oi6ARjE6F': 'one', // Light
  'shadowdark:7uTblEDfklCO1et7': 'many', // Lightning Bolt
  'shadowdark:zT2CPkcKOyhLaDMJ': 'one', // Loki's Trickery
  'shadowdark:H1FzDvXkyv1rScmR': 'many', // Magic Circle
  'shadowdark:T17hSoJlvZ9kfvNY': 'one', // Magic Missile
  'shadowdark:ECq0V2V5QnsHfBWG': 'many', // Mass Cure
  'shadowdark:T8NL6GglkMi1FmVr': 'many', // Mistletoe
  'shadowdark:EQNDaZJ71fyOYCHb': 'one', // Moonbeam
  'shadowdark:NdxoRY1HUpq3aD1V': 'self', // Mother of Night
  'shadowdark:oxISN13brsvDOJl1': 'one', // Nightmare
  'shadowdark:R2wsJJPkIQwLa6Ea': 'one', // Passwall
  'shadowdark:lZgyICYRkzScPVDU': 'one', // Pillar of Salt
  'shadowdark:USZdyAHWo75zcgIX': 'one', // Pin Doll
  'shadowdark:WlnajkFi0WquohS1': 'many', // Plane Shift
  'shadowdark:ed4uEm53IRBonnxY': 'many', // Plane Shift
  'shadowdark:RbTZZt6qa2MAQz96': 'one', // Poison
  'shadowdark:1ZAZQsFvPBEZPkVP': 'one', // Polymorph
  'shadowdark:b1ZHAbGQRFPqgLMv': 'one', // Polymorph
  'shadowdark:471T74oeeDcmvzOM': 'one', // Potion
  'shadowdark:ttcu6Hcf7zUzxJmk': 'one', // Power Word Kill
  'shadowdark:71VbHnopcTmRXz47': 'one', // Prismatic Orb
  'shadowdark:P9LFIH0PW4Zlx3RG': 'one', // Protection from Energy
  'shadowdark:CH5fnXxghhGQlr7h': 'one', // Protection From Evil
  'shadowdark:ZNBBGiXdR7bEpE79': 'one', // Protection From Evil
  'shadowdark:JuO97AW78TLywZKW': 'one', // Puppet
  'shadowdark:bfsyqJoukCiEdl8o': 'one', // Ragnarok
  'shadowdark:MkpBTRyylYi3oQr6': 'one', // Raven
  'shadowdark:hhCpwnqFy8ntO0jU': 'many', // Rebuke Unholy
  'shadowdark:CawYInZc9iM0jBOj': 'one', // Regenerate
  'shadowdark:B091clRxdPW3SQ4G': 'many', // Resilient Sphere
  'shadowdark:RA0fvMGZEepFAV2L': 'one', // Restoration
  'shadowdark:v1JCvx3zgq5OEGv9': 'one', // Sacrifice
  'shadowdark:FrdLzy8cWPcVS2Mz': 'self', // Scrying
  'shadowdark:Pc1xrhY9eutcralv': 'self', // Scrying
  'shadowdark:AnJVapep2NJoicUP': 'one', // Sending
  'shadowdark:tYAZnAhSqz7ly6Om': 'one', // Shadowdance
  'shadowdark:1kzQiWXZDs6BOVxs': 'many', // Silence
  'shadowdark:n1I5OLR6M2e0jLbi': 'many', // Sleep
  'shadowdark:XDCTxgslSO8DnEBa': 'one', // Smite
  'shadowdark:P44kXQZ8PDtOWzag': 'one', // Soul Jar
  'shadowdark:wKrVyVF3ey5suZeA': 'one', // Soulbind
  'shadowdark:3U4gQZLbhYtkEcej': 'one', // Speak with Dead
  'shadowdark:mSj7rWHDvhIIBsAm': 'one', // Speak with Dead
  'shadowdark:u5L1U39xj8Jfdl8A': 'one', // Speak with Dead
  'shadowdark:ahqUZZwx5YLL44tn': 'one', // Summon Extraplanar
  'shadowdark:M7RO2ZWyGbujabbr': 'many', // Swarm
  'shadowdark:AZo6rYWOo0SHvpxZ': 'one', // Telekinesis
  'shadowdark:F9tt99DLLvAGukpg': 'many', // Teleport
  'shadowdark:1bakBCbVDXHiRvTN': 'one', // Thor's Thunder
  'shadowdark:YDZEbLXu1PJrPAdY': 'one', // Toadstool
  'shadowdark:sFAGFCh8390dnfi2': 'one', // Trance
  'shadowdark:mByUvcHIVEPWscfH': 'many', // Turn Undead
  'shadowdark:uQT1o2UAJ9KbVrsv': 'one', // Valkyrie
  'shadowdark:8vzMZpe3czsy8lLl': 'one', // Void Stare
  'shadowdark:uHAZVTt5bXwQvhFy': 'one', // Wall of Force
  'shadowdark:JwaJs0s9eVpPHgA3': 'many', // Web
  'shadowdark:ESN7yIHq9KrItCI8': 'one', // Whisper
  'shadowdark:QTJ2o32K9NE0GCVF': 'one', // Willowman
  'shadowdark:hMGQuETjBxuMwjsR': 'self', // Wish
  'shadowdark:Dk64m8eDsEx235lo': 'one', // Witchlight
  'shadowdark:dcJYXGh3oSYl7rlH': 'one', // World Serpent
  'shadowdark:UnuvZF7OhxP4W1WW': 'one', // World Tree
  'shadowdark:rbxbreRgifutM9by': 'one', // Zone of Truth
  'unnatural-selection:h1xA1gWlxOdaNIP7': 'one', // Arrow of Hornets
  'unnatural-selection:Lyanak2muTSmTk9K': 'one', // Barkhide
  'unnatural-selection:Eva2kXjsnMMkkenY': 'one', // Bonebound Sentry
  'unnatural-selection:QUC9mOcmDK82xNiQ': 'one', // Bonefire
  'unnatural-selection:CVMmyj1dbrSCIbKJ': 'many', // Call to the Wild
  'unnatural-selection:Zc0uzaYzx59zKFzd': 'many', // Carrion Stench
  'unnatural-selection:hYB5EsqnnkKbuWJC': 'many', // Charm Animals
  'unnatural-selection:hTHOygdRbrGiwduz': 'one', // Corpse Companion
  'unnatural-selection:O9LmVWwCIKV3MLVs': 'one', // Create Corpse
  'unnatural-selection:WC8HDYqFdRykSxlH': 'one', // Create Tree
  'unnatural-selection:vY1FBp5GXOu0UaqL': 'many', // Dance of the Drum
  'unnatural-selection:q9AnUSK8MfrV2IbS': 'many', // Darkness
  'unnatural-selection:yx1sMTWkfcoaibPT': 'one', // Deadlight
  'unnatural-selection:kEHpCLnM15FzUtIS': 'many', // Divine Intervention
  'unnatural-selection:Mz9ah5OocVIvHhxF': 'one', // Fireskull Familiar
  'unnatural-selection:fpx8VP9uRVQN08XQ': 'many', // Flora's Embrace
  'unnatural-selection:alxahSPKhCVT8mGy': 'one', // Foresee Good
  'unnatural-selection:HlOUWKLeqtitEItD': 'many', // Fungal Cloud
  'unnatural-selection:75BHlE0qnp6PEMTR': 'one', // Ghoulish Claws
  'unnatural-selection:bCejw3yCxtUjRhjq': 'many', // Gift of Earth
  'unnatural-selection:rJS75ir9QPcHjZjk': 'many', // Grace of the Gazelle
  'unnatural-selection:MNnBn8h8ucLZIcrO': 'many', // Grasp from the Grave
  'unnatural-selection:q3hEfif9h5AFLr9K': 'one', // Grub Geyser
  'unnatural-selection:dijE6OOO2XgU6FHM': 'one', // Healing Sprout
  'unnatural-selection:M0GrhsdhgXhQtmle': 'many', // Heart of the Lion
  'unnatural-selection:6pUz7Ml1XzWSeSx8': 'many', // Hiss of the Viper
  'unnatural-selection:EbnUewxHuzezyell': 'one', // Know Intention
  'unnatural-selection:k6BrpDylB1QJl3La': 'self', // Locate Corpse
  'unnatural-selection:wGIKytEMLRESl7Br': 'many', // Obscuring Spores
  'unnatural-selection:Gb5OEQZ1Y4UDFMUm': 'one', // Prevent Decay
  'unnatural-selection:uOLOfF4ZPVAzJcgW': 'one', // Protection from Undead
  'unnatural-selection:zgsIcZ7I98jlYQo8': 'one', // Reduce Animal
  'unnatural-selection:ZSguB3WlpXpSgheN': 'self', // Sacred Bounty
  'unnatural-selection:z70J2goW5AnPZzXP': 'many', // Shamanic Purge
  'unnatural-selection:pGEDLDhTN4mFCGcZ': 'many', // Shell of the Turtle
  'unnatural-selection:uMwOVyz2TjlDNfIg': 'one', // Speak with Dead
  'unnatural-selection:gl1Re2qm7eDujto8': 'one', // Spectral Scythe
  'unnatural-selection:FlJnZffjymrS2U3X': 'one', // Thrall Offering
  'unnatural-selection:psLrPvaw8o8ksO1z': 'one', // Torch of Fireflies
  'unnatural-selection:E6hrMYvPXKM6ITN0': 'one', // Touch of Fatigue
  'unnatural-selection:ieWNXwft3kHxzMsy': 'one', // Tree Assault
  'unnatural-selection:yUk96fVFRHg6mr6a': 'many', // Tree Guardian
  'unnatural-selection:RegsNK0B5L1cdX3L': 'one', // Undeath Blessing
  'unnatural-selection:LYj1rgHt753I3Oi2': 'one', // Vicious Bite
  'unnatural-selection:5PjCVeuZtH5djQWk': 'many', // Voice of Verity
  'unnatural-selection:D8txBxbIkU4G7jXl': 'one', // Whip of Fire Ants
};

/** Spells whose text can be read in more than one way, with the reason. Their target above is a choice. */
export const UNCLEAR_SPELL_TARGETS: Record<string, string> = {
  'shadowdark:DIqnzk2352ycs9e6': 'moves with the caster, but also acts on others inside', // Antimagic Shell
  'shadowdark:TDfCS0FVOPCogm4A': 'anyone can react to it, but only one creature is enchanted', // Beguile
  'shadowdark:IKeJTVUWWMWy9Rvp': 'the rider is not said to be the caster', // Broomstick
  'shadowdark:RQGpRHGd04HiuI2Q': 'the number of beings is not stated', // Dominion
  'shadowdark:oWLFhPwhdJKAJAmP': 'applies to whoever sees it', // Illusion
  'shadowdark:NdxoRY1HUpq3aD1V': 'the result is open', // Mother of Night
  'shadowdark:RbTZZt6qa2MAQz96': 'cast on one object, which can then harm several creatures', // Poison
  'shadowdark:B091clRxdPW3SQ4G': 'surrounds the caster, but covers an area', // Resilient Sphere
  'shadowdark:FrdLzy8cWPcVS2Mz': 'the caster sees, but the creatures seen may roll a check', // Scrying
  'shadowdark:Pc1xrhY9eutcralv': 'the caster sees, but the creatures seen may roll a check', // Scrying
  'shadowdark:hMGQuETjBxuMwjsR': 'the result is open', // Wish
  'unnatural-selection:k6BrpDylB1QJl3La': 'finds one corpse, but only the caster learns something', // Locate Corpse
  'unnatural-selection:ZSguB3WlpXpSgheN': 'may mean the caster or the whole group', // Sacred Bounty
  'unnatural-selection:ieWNXwft3kHxzMsy': 'one tree, which can hit different opponents', // Tree Assault
};
