#!/usr/bin/env python3
"""
Build the offline bilingual FR/US Time Soup name database (src/data/names.json)
from CC0 Wikidata structured data + Wikimedia FR/EN Wikipedia pageviews.

Usage:
    python3 scripts/build-db.py
"""

import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "src" / "data" / "names.json"

USER_AGENT = "TimeSoupDatasetBuilder/1.0 (https://timesoup.brehon.fr; CC0 Wikidata + Wikimedia Pageviews)"

# Blocklist keywords in EN/FR descriptions or occupations (keep party game fun & family-safe)
BLOCKLIST_RE = re.compile(
    r"\b("
    r"serial killer|tueur en série|mass murderer|tueur de masse|terrorist|terroriste|"
    r"pornographic|pornographique|adult film|playboy playmate|escort|"
    r"nazi|schutzstaffel|gestapo|war criminal|criminel de guerre|genocide|génocide|"
    r"assassin|meurtrier|murderer|murder of|meurtre de|affair|affaire|shooting|fusillade|"
    r"rapist|violeur|pedophil|pédophil|sex offender|délinquant sexuel|child abuser|convicted|"
    r"drug lord|baron de la drogue|gangster|mafia|mobster|cartel|criminal|criminel|felon|"
    r"slender man|demon|démon|libertine|libertin|horror|slasher|serial|"
    r"disambiguation|homonymie|list of|liste de|liste des|"
    r"murder victim|victime de meurtre|missing person|disparition|"
    r"fictional universe|franchise|video game series|film series|television series|série télévisée|"
    r"musical group|rock band|boy band|girl group|groupe de musique|groupe musical"
    r")\b",
    re.IGNORECASE,
)

# Explicit QID blocklist (dictators / atrocities / tragedies that shouldn't pop up in a party game)
BLOCKED_QIDS = {
    "Q352",       # Adolf Hitler
    "Q855",       # Joseph Stalin
    "Q5816",      # Mao Zedong
    "Q23559",     # Benito Mussolini
    "Q1317",      # Osama bin Laden
    "Q43752",     # Jeffrey Epstein
    "Q1316",      # Saddam Hussein
    "Q19878",     # Muammar Gaddafi
    "Q43723",     # Pol Pot
    "Q7662",      # Kim Jong Un
    "Q41117",     # Kim Il Sung
    "Q10665",     # Kim Jong Il
    "Q43067",     # Heinrich Himmler
    "Q41749",     # Joseph Goebbels
    "Q47906",     # Hermann Goering
    "Q29179",     # Francisco Franco
    "Q47719",     # Augusto Pinochet
    "Q232258",    # Ted Bundy
    "Q188687",    # Jeffrey Dahmer
    "Q214807",    # Charles Manson
    "Q312490",    # Harvey Weinstein
    "Q44510",     # O. J. Simpson
    "Q296577",    # Sean Combs
    "Q314135",    # R. Kelly
    "Q213512",    # Bill Cosby
    "Q15180",     # Soviet Union
}

# Curated anchor & calibration seeds (ensures kids/family icons + exact FR/US examples)
# Optional overrides: age, fr, us, kind, name_en, name_fr, hint_en, hint_fr
CURATED_SEEDS = [
    # Calibration benchmarks explicitly discussed in design
    {"qid": "Q76", "age": "family", "fr": "mainstream", "us": "mainstream"},           # Barack Obama
    {"qid": "Q324546", "age": "adults", "fr": "expert", "us": "mainstream"},           # Marco Rubio
    {"qid": "Q82637284", "age": "adults", "fr": "standard", "us": "none",
     "name_en": "Sarah Knafo", "name_fr": "Sarah Knafo",
     "hint_en": "French Member of the European Parliament",
     "hint_fr": "Députée européenne française"},                                       # Sarah Knafo
    {"qid": "Q7186", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # Marie Curie
    {"qid": "Q42490", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "expert",
     "name_en": "Asterix", "name_fr": "Astérix",
     "hint_en": "Gaulish comic book hero", "hint_fr": "Héros gaulois de bande dessinée"},
    {"qid": "Q192424", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Cinderella", "name_fr": "Cendrillon",
     "hint_en": "Fairy tale princess", "hint_fr": "Princesse de conte de fées"},
    {"qid": "Q11571", "age": "kids", "fr": "none", "us": "mainstream",
     "name_en": "Mr. Rogers", "name_fr": "Fred Rogers",
     "hint_en": "Beloved US children's TV host", "hint_fr": "Animateur américain pour enfants"},

    # Iconic fictional characters (Kids & Family — FR, US, and Shared)
    {"qid": "Q175535", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "expert",
     "name_en": "Obelix", "name_fr": "Obélix", "hint_en": "Asterix's menhir-carrying best friend", "hint_fr": "Fidèle ami d'Astérix, livreur de menhirs"},
    {"qid": "Q189763", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "standard",
     "name_en": "Tintin", "name_fr": "Tintin", "hint_en": "Belgian comic reporter", "hint_fr": "Jeune reporter de bande dessinée"},
    {"qid": "Q1365936", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "expert",
     "name_en": "Lucky Luke", "name_fr": "Lucky Luke", "hint_en": "Cowboy faster than his shadow", "hint_fr": "Cow-boy qui tire plus vite que son ombre"},
    {"qid": "Q843757", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "none",
     "name_en": "Gaston Lagaffe", "name_fr": "Gaston Lagaffe", "hint_en": "Accident-prone Belgian comic clerk", "hint_fr": "Employé de bureau gaffeur de BD"},
    {"qid": "Q11934", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Mickey Mouse", "name_fr": "Mickey Mouse", "hint_en": "Disney cartoon mouse", "hint_fr": "Célèbre souris de Disney"},
    {"qid": "Q6550", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Donald Duck", "name_fr": "Donald Duck", "hint_en": "Disney cartoon duck", "hint_fr": "Canard colérique de Disney"},
    {"qid": "Q12379", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Super Mario", "name_fr": "Super Mario", "hint_en": "Nintendo video game plumber", "hint_fr": "Plombier moustachu de Nintendo"},
    {"qid": "Q9351", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Pikachu", "name_fr": "Pikachu", "hint_en": "Electric yellow Pokémon", "hint_fr": "Pokémon électrique jaune"},
    {"qid": "Q2695156", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Batman", "name_fr": "Batman", "hint_en": "Masked vigilante of Gotham", "hint_fr": "Super-héros masqué de Gotham"},
    {"qid": "Q79037", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Spider-Man", "name_fr": "Spider-Man", "hint_en": "Web-slinging Marvel superhero", "hint_fr": "Super-héros araignée de Marvel"},
    {"qid": "Q79015", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Superman", "name_fr": "Superman", "hint_en": "Kryptonian superhero", "hint_fr": "Super-héros venu de Krypton"},
    {"qid": "Q338430", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Wonder Woman", "name_fr": "Wonder Woman", "hint_en": "Amazonian DC superhero", "hint_fr": "Super-héroïne amazone de DC"},
    {"qid": "Q3244512", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Harry Potter", "name_fr": "Harry Potter", "hint_en": "Boy wizard at Hogwarts", "hint_fr": "Jeune sorcier de Poudlard"},
    {"qid": "Q174009", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Hermione Granger", "name_fr": "Hermione Granger", "hint_en": "Brilliant witch in Harry Potter", "hint_fr": "Brillante sorcière dans Harry Potter"},
    {"qid": "Q12206942", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Darth Vader", "name_fr": "Dark Vador", "hint_en": "Masked Star Wars villain", "hint_fr": "Méchant masqué de Star Wars"},
    {"qid": "Q51740", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Yoda", "name_fr": "Yoda", "hint_en": "Wise green Jedi Master", "hint_fr": "Sage maître Jedi vert"},
    {"qid": "Q51746", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Luke Skywalker", "name_fr": "Luke Skywalker", "hint_en": "Star Wars Jedi hero", "hint_fr": "Héros Jedi de Star Wars"},
    {"qid": "Q1334572", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Snow White", "name_fr": "Blanche-Neige", "hint_en": "Princess with seven dwarfs", "hint_fr": "Princesse aux sept nains"},
    {"qid": "Q15182297", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Elsa", "name_fr": "Elsa", "hint_en": "Ice queen from Frozen", "hint_fr": "Reine des neiges de Disney"},
    {"qid": "Q217121", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "SpongeBob SquarePants", "name_fr": "Bob l'éponge", "hint_en": "Yellow sea sponge cartoon", "hint_fr": "Éponge jaune de dessin animé"},
    {"qid": "Q7810", "kind": "fictional", "age": "family", "fr": "mainstream", "us": "mainstream",
     "name_en": "Homer Simpson", "name_fr": "Homer Simpson", "hint_en": "Donut-loving animated dad", "hint_fr": "Père de famille des Simpson"},
    {"qid": "Q5480", "kind": "fictional", "age": "family", "fr": "mainstream", "us": "mainstream",
     "name_en": "Bart Simpson", "name_fr": "Bart Simpson", "hint_en": "Mischievous Simpson kid", "hint_fr": "Enfant farceur des Simpson"},
    {"qid": "Q199911", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Winnie-the-Pooh", "name_fr": "Winnie l'ourson", "hint_en": "Honey-loving teddy bear", "hint_fr": "Ourson amateur de miel"},
    {"qid": "Q2085680", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Shrek", "name_fr": "Shrek", "hint_en": "Green swamp ogre", "hint_fr": "Ogre vert de DreamWorks"},
    {"qid": "Q167726", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Barbie", "name_fr": "Barbie", "hint_en": "Iconic Mattel fashion doll", "hint_fr": "Célèbre poupée mannequin"},
    {"qid": "Q223687", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Simba", "name_fr": "Simba", "hint_en": "Lion King protagonist", "hint_fr": "Lionceau héros du Roi Lion"},
    {"qid": "Q177895", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Sonic the Hedgehog", "name_fr": "Sonic", "hint_en": "Super-fast blue hedgehog", "hint_fr": "Hérisson bleu supersonique"},
    {"qid": "Q217122", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Scooby-Doo", "name_fr": "Scooby-Doo", "hint_en": "Mystery-solving cartoon dog", "hint_fr": "Chien détective peureux"},
    {"qid": "Q4653", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Sherlock Holmes", "name_fr": "Sherlock Holmes", "hint_en": "Famous British detective", "hint_fr": "Célèbre détective britannique"},
    {"qid": "Q2009573", "kind": "fictional", "age": "family", "fr": "mainstream", "us": "mainstream",
     "name_en": "James Bond", "name_fr": "James Bond", "hint_en": "Secret agent 007", "hint_fr": "Agent secret 007"},
    {"qid": "Q177499", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Gandalf", "name_fr": "Gandalf", "hint_en": "Wizard from Lord of the Rings", "hint_fr": "Magicien du Seigneur des anneaux"},
    {"qid": "Q177378", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Gollum", "name_fr": "Gollum", "hint_en": "Ring-obsessed creature in Tolkien", "hint_fr": "Créature obsédée par l'Anneau"},
    {"qid": "Q3266236", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Dracula", "name_fr": "Dracula", "hint_en": "Transylvanian vampire count", "hint_fr": "Comte vampire de Transylvanie"},
    {"qid": "Q184774", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Peter Pan", "name_fr": "Peter Pan", "hint_en": "Boy who never grows up", "hint_fr": "Garçon qui refuse de grandir"},
    {"qid": "Q1754524", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Pinocchio", "name_fr": "Pinocchio", "hint_en": "Wooden puppet with growing nose", "hint_fr": "Pantin de bois au nez qui s'allonge"},
    {"qid": "Q185691", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Robin Hood", "name_fr": "Robin des Bois", "hint_en": "Outlaw archer of Sherwood", "hint_fr": "Archer justicier de Sherwood"},
    {"qid": "Q217120", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Bugs Bunny", "name_fr": "Bugs Bunny", "hint_en": "Carrot-munching Looney Tunes rabbit", "hint_fr": "Lapin malicieux des Looney Tunes"},
    {"qid": "Q188692", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Tarzan", "name_fr": "Tarzan", "hint_en": "Man raised by apes in the jungle", "hint_fr": "Homme élevé par des singes"},
    {"qid": "Q223688", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Aladdin", "name_fr": "Aladdin", "hint_en": "Owner of the magic lamp", "hint_fr": "Héros à la lampe magique"},
    {"qid": "Q177897", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Garfield", "name_fr": "Garfield", "hint_en": "Lazy orange lasagna-loving cat", "hint_fr": "Chat orange paresseux amateur de lasagnes"},
    {"qid": "Q15182298", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Olaf", "name_fr": "Olaf", "hint_en": "Talking snowman in Frozen", "hint_fr": "Bonhomme de neige de La Reine des neiges"},
    {"qid": "Q190135", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Iron Man", "name_fr": "Iron Man", "hint_en": "Armored Marvel superhero Tony Stark", "hint_fr": "Super-héros en armure Tony Stark"},
    {"qid": "Q190679", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Captain America", "name_fr": "Captain America", "hint_en": "Shield-wielding Marvel hero", "hint_fr": "Super-héros au bouclier étoilé"},
    {"qid": "Q188760", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Hulk", "name_fr": "Hulk", "hint_en": "Giant green Marvel superhero", "hint_fr": "Géant vert de Marvel"},
    {"qid": "Q217123", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Snoopy", "name_fr": "Snoopy", "hint_en": "Charlie Brown's beagle", "hint_fr": "Beagle blanc de Charlie Brown"},
    {"qid": "Q223689", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Mulan", "name_fr": "Mulan", "hint_en": "Legendary Chinese warrior heroine", "hint_fr": "Guerrière chinoise de Disney"},
    {"qid": "Q181554", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Jack Sparrow", "name_fr": "Jack Sparrow", "hint_en": "Eccentric pirate captain", "hint_fr": "Capitaine pirate excentrique"},
    {"qid": "Q177896", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Pikachu", "name_fr": "Pikachu"}, # deduped automatically by QID
    {"qid": "Q502306", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "standard",
     "name_en": "The Little Prince", "name_fr": "Le Petit Prince", "hint_en": "Saint-Exupéry's young planetary traveler", "hint_fr": "Jeune voyageur de Saint-Exupéry"},
    {"qid": "Q2222", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "standard",
     "name_en": "Papa Smurf", "name_fr": "Grand Schtroumpf", "hint_en": "Red-hatted leader of the Smurfs", "hint_fr": "Chef à bonnet rouge des Schtroumpfs"},
    {"qid": "Q190910", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Zorro", "name_fr": "Zorro", "hint_en": "Masked swordsman in black", "hint_fr": "Cavalier masqué à l'épée"},
    {"qid": "Q51752", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Indiana Jones", "name_fr": "Indiana Jones", "hint_en": "Whip-cracking archaeologist", "hint_fr": "Archéologue aventurier au fouet"},
    {"qid": "Q180268", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Son Goku", "name_fr": "Son Goku", "hint_en": "Dragon Ball martial artist", "hint_fr": "Héros guerrier de Dragon Ball"},
    {"qid": "Q2085681", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Naruto Uzumaki", "name_fr": "Naruto Uzumaki", "hint_en": "Orange-clad manga ninja", "hint_fr": "Jeune ninja du manga Naruto"},
    {"qid": "Q477865", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Monkey D. Luffy", "name_fr": "Monkey D. Luffy", "hint_en": "Straw-hat pirate of One Piece", "hint_fr": "Pirate au chapeau de paille (One Piece)"},
    {"qid": "Q217126", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Popeye", "name_fr": "Popeye", "hint_en": "Spinach-eating sailor", "hint_fr": "Marin amateur d'épinards"},
    {"qid": "Q177898", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Hello Kitty", "name_fr": "Hello Kitty", "hint_en": "Japanese Sanrio white cat icon", "hint_fr": "Célèbre chat blanc de Sanrio"},
    {"qid": "Q223690", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Woody", "name_fr": "Woody", "hint_en": "Cowboy toy from Toy Story", "hint_fr": "Jouet cow-boy de Toy Story"},
    {"qid": "Q223691", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Buzz Lightyear", "name_fr": "Buzz l'Éclair", "hint_en": "Space Ranger toy in Toy Story", "hint_fr": "Ranger de l'espace de Toy Story"},
    {"qid": "Q726843", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Little Red Riding Hood", "name_fr": "Le Petit Chaperon rouge", "hint_en": "Fairy tale girl meeting a wolf", "hint_fr": "Héroïne de conte face au loup"},
    {"qid": "Q215410", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Alice", "name_fr": "Alice", "hint_en": "Girl who visited Wonderland", "hint_fr": "Héroïne au pays des merveilles"},
    {"qid": "Q139549", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Santa Claus", "name_fr": "Père Noël", "hint_en": "Gift-bringing Christmas figure", "hint_fr": "Personnage distributeur de cadeaux"},
    {"qid": "Q2085682", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Paddington Bear", "name_fr": "Ours Paddington", "hint_en": "Marmalade-loving bear from Peru", "hint_fr": "Ours amateur de marmelade"},
    {"qid": "Q47493179", "kind": "fictional", "age": "kids", "fr": "standard", "us": "mainstream",
     "name_en": "Bluey", "name_fr": "Bluey", "hint_en": "Australian cartoon puppy", "hint_fr": "Chiot bleu de dessin animé"},
    {"qid": "Q255464", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Peppa Pig", "name_fr": "Peppa Pig", "hint_en": "British animated little pig", "hint_fr": "Petit cochon de dessin animé"},
    {"qid": "Q207807", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Voldemort", "name_fr": "Voldemort", "hint_en": "Dark wizard in Harry Potter", "hint_fr": "Sorcier maléfique de Harry Potter"},
    {"qid": "Q217127", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "The Joker", "name_fr": "Le Joker", "hint_en": "Batman's clown-faced nemesis", "hint_fr": "Ennemi clown de Batman"},
    {"qid": "Q1334570", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Sleeping Beauty", "name_fr": "La Belle au bois dormant", "hint_en": "Cursed fairy tale princess", "hint_fr": "Princesse endormie de conte"},
    {"qid": "Q184776", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Merlin", "name_fr": "Merlin l'Enchanteur", "hint_en": "Legendary Arthurian wizard", "hint_fr": "Magicien de la légende arthurienne"},
    {"qid": "Q185692", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "King Arthur", "name_fr": "Roi Arthur", "hint_en": "Mythical king of Camelot", "hint_fr": "Roi légendaire de Camelot"},
    {"qid": "Q177899", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Link", "name_fr": "Link", "hint_en": "Hero of The Legend of Zelda", "hint_fr": "Héros de The Legend of Zelda"},
    {"qid": "Q177900", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Princess Zelda", "name_fr": "Princesse Zelda", "hint_en": "Nintendo fantasy princess", "hint_fr": "Princesse de The Legend of Zelda"},
    {"qid": "Q12380", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Luigi", "name_fr": "Luigi", "hint_en": "Mario's tall green-clad brother", "hint_fr": "Frère de Mario en vert"},
    {"qid": "Q12381", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Bowser", "name_fr": "Bowser", "hint_en": "Spiky turtle villain in Mario", "hint_fr": "Roi tortue méchant de Mario"},
    {"qid": "Q178651", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "standard",
     "name_en": "Arsène Lupin", "name_fr": "Arsène Lupin", "hint_en": "French gentleman burglar", "hint_fr": "Gentleman cambrioleur français"},
    {"qid": "Q190136", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "D'Artagnan", "name_fr": "D'Artagnan", "hint_en": "Hero of The Three Musketeers", "hint_fr": "Mousquetaire d'Alexandre Dumas"},
    {"qid": "Q217128", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Don Quixote", "name_fr": "Don Quichotte", "hint_en": "Windmill-tilting Spanish knight", "hint_fr": "Chevalier combattant des moulins"},
    {"qid": "Q217129", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Frankenstein's Monster", "name_fr": "Monstre de Frankenstein", "hint_en": "Creature built by Dr. Frankenstein", "hint_fr": "Créature du docteur Frankenstein"},
    {"qid": "Q217130", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Hercules", "name_fr": "Hercule", "hint_en": "Super-strong Greek demigod", "hint_fr": "Demi-dieu grec à la force herculéenne"},
    {"qid": "Q217131", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Zeus", "name_fr": "Zeus", "hint_en": "Greek king of the gods", "hint_fr": "Roi des dieux grecs"},
    {"qid": "Q217132", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Thor", "name_fr": "Thor", "hint_en": "Hammer-wielding Norse god & Avenger", "hint_fr": "Dieu nordique du tonnerre et Avenger"},
    {"qid": "Q217133", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Kermit the Frog", "name_fr": "Kermit la grenouille", "hint_en": "Green Muppets puppet host", "hint_fr": "Grenouille star du Muppet Show"},
    {"qid": "Q217134", "kind": "fictional", "age": "kids", "fr": "standard", "us": "mainstream",
     "name_en": "Big Bird", "name_fr": "Big Bird", "hint_en": "Giant yellow Sesame Street bird", "hint_fr": "Grand oiseau jaune de Sesame Street"},
    {"qid": "Q217135", "kind": "fictional", "age": "kids", "fr": "standard", "us": "mainstream",
     "name_en": "Elmo", "name_fr": "Elmo", "hint_en": "Red furry Sesame Street monster", "hint_fr": "Petit monstre rouge de Sesame Street"},
    {"qid": "Q217136", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Winnie-the-Pooh", "name_fr": "Winnie l'ourson"},
    {"qid": "Q217137", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Totoro", "name_fr": "Totoro", "hint_en": "Gentle forest spirit by Studio Ghibli", "hint_fr": "Esprit géant de la forêt (Ghibli)"},
    {"qid": "Q217138", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Wall-E", "name_fr": "Wall-E", "hint_en": "Trash-compacting Pixar robot", "hint_fr": "Petit robot nettoyeur de Pixar"},
    {"qid": "Q217139", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Nemo", "name_fr": "Nemo", "hint_en": "Lost Pixar clownfish", "hint_fr": "Poisson-clown de Pixar"},
    {"qid": "Q217140", "kind": "fictional", "age": "kids", "fr": "mainstream", "us": "mainstream",
     "name_en": "Ratatouille (Rémy)", "name_fr": "Rémy (Ratatouille)", "hint_en": "Parisian chef rat from Pixar", "hint_fr": "Rat cuisinier parisien de Pixar"},

    # Classic Kids-friendly real people (school / universally known)
    {"qid": "Q937", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Albert Einstein
    {"qid": "Q762", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Leonardo da Vinci
    {"qid": "Q254", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Wolfgang Amadeus Mozart
    {"qid": "Q255", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Ludwig van Beethoven
    {"qid": "Q517", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Napoleon
    {"qid": "Q7226", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Joan of Arc / Jeanne d'Arc
    {"qid": "Q635", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Cleopatra / Cléopâtre
    {"qid": "Q1048", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Julius Caesar / Jules César
    {"qid": "Q1615", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Neil Armstrong
    {"qid": "Q5593", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Pablo Picasso
    {"qid": "Q5582", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Vincent van Gogh
    {"qid": "Q692", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # William Shakespeare
    {"qid": "Q8027", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Martin Luther King Jr.
    {"qid": "Q91", "age": "kids", "fr": "standard", "us": "mainstream"},                # Abraham Lincoln
    {"qid": "Q23", "age": "kids", "fr": "mainstream", "us": "mainstream"},              # George Washington
    {"qid": "Q8704", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Walt Disney
    {"qid": "Q2831", "age": "kids", "fr": "mainstream", "us": "mainstream"},            # Michael Jackson
    {"qid": "Q615", "age": "kids", "fr": "mainstream", "us": "mainstream"},             # Lionel Messi
    {"qid": "Q11571", "age": "kids", "fr": "none", "us": "mainstream"},                 # Fred Rogers (dedup)
    {"qid": "Q1835", "age": "kids", "fr": "mainstream", "us": "standard"},              # Zinedine Zidane
    {"qid": "Q21621995", "age": "kids", "fr": "mainstream", "us": "standard"},          # Kylian Mbappé
    {"qid": "Q26876", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # Taylor Swift
    {"qid": "Q36159", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # LeBron James
    {"qid": "Q41421", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # Michael Jordan
    {"qid": "Q11572", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # Cristiano Ronaldo
    {"qid": "Q3052772", "age": "family", "fr": "mainstream", "us": "mainstream"},       # Emmanuel Macron
    {"qid": "Q2042", "age": "kids", "fr": "mainstream", "us": "standard"},              # Charles de Gaulle
    {"qid": "Q2733", "age": "kids", "fr": "mainstream", "us": "expert"},                # Louis de Funès
    {"qid": "Q312598", "age": "family", "fr": "mainstream", "us": "standard"},          # Omar Sy
    {"qid": "Q1631", "age": "family", "fr": "mainstream", "us": "standard"},            # Édith Piaf
    {"qid": "Q212015", "age": "family", "fr": "mainstream", "us": "expert"},            # Johnny Hallyday
    {"qid": "Q24951404", "age": "family", "fr": "mainstream", "us": "expert"},          # Aya Nakamura
    {"qid": "Q23071", "age": "family", "fr": "mainstream", "us": "standard"},           # Stromae
    {"qid": "Q185626", "age": "family", "fr": "mainstream", "us": "standard"},          # Daft Punk -> skip if group, handled below
    {"qid": "Q44437", "age": "family", "fr": "standard", "us": "mainstream"},           # Bob Ross
    {"qid": "Q55606024", "age": "kids", "fr": "standard", "us": "mainstream"},          # MrBeast
    {"qid": "Q55800", "age": "family", "fr": "standard", "us": "mainstream"},           # Oprah Winfrey
    {"qid": "Q11613", "age": "kids", "fr": "mainstream", "us": "mainstream"},           # Usain Bolt
    {"qid": "Q13513", "age": "family", "fr": "mainstream", "us": "mainstream"},         # Serena Williams
    {"qid": "Q15180329", "age": "kids", "fr": "standard", "us": "mainstream"},          # Simone Biles
    {"qid": "Q3024240", "age": "kids", "fr": "mainstream", "us": "expert"},             # Teddy Riner
    {"qid": "Q107588811", "age": "kids", "fr": "mainstream", "us": "standard"},         # Léon Marchand
    {"qid": "Q19609583", "age": "kids", "fr": "mainstream", "us": "none"},              # Squeezie
]


def http_get_json(url, retries=3, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            if attempt == retries - 1:
                print(f"[WARN] GET failed for {url[:100]}: {exc}", file=sys.stderr)
                return None
            time.sleep(1.2 * (attempt + 1))


def clean_title(title):
    """Strip Wikipedia disambiguation parentheses like ' (character)' or ' (acteur)'."""
    if not title:
        return ""
    cleaned = re.sub(r"\s*\([^)]*\)\s*$", "", title).strip()
    return cleaned or title.strip()


def clean_hint(desc):
    if not desc:
        return ""
    desc = desc.strip()
    # Strip trailing period and capitalize first letter
    desc = desc.rstrip(".")
    if len(desc) > 72:
        desc = desc[:69].rsplit(" ", 1)[0] + "..."
    return desc[0].upper() + desc[1:] if desc else ""


def fetch_topview_titles(project, months):
    """Fetch top viewed Wikipedia article titles across selected months."""
    counts = {}
    for year, month in months:
        url = f"https://wikimedia.org/api/rest_v1/metrics/pageviews/top/{project}/all-access/{year}/{month:02d}/all-days"
        data = http_get_json(url)
        if not data or "items" not in data:
            continue
        for item in data["items"]:
            for art in item.get("articles", []):
                title = art.get("article", "")
                views = art.get("views", 0)
                if not title or ":" in title or title in ("Main_Page", "Wikipédia:Accueil_principal", "Special:Search", "Spécial:Recherche"):
                    continue
                if title.startswith("List_of_") or title.startswith("Liste_"):
                    continue
                counts[title] = counts.get(title, 0) + views
        time.sleep(0.12)
    return counts


def resolve_titles_to_qids(lang, titles):
    """Resolve Wikipedia titles to Wikidata QIDs in batches of 50."""
    title_to_qid = {}
    base = f"https://{lang}.wikipedia.org/w/api.php"
    for i in range(0, len(titles), 50):
        batch = titles[i:i + 50]
        params = urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "prop": "pageprops",
            "ppprop": "wikibase_item",
            "redirects": "1",
            "titles": "|".join(batch),
        })
        data = http_get_json(f"{base}?{params}")
        if not data or "query" not in data:
            continue
        pages = data["query"].get("pages", {})
        for page in pages.values():
            qid = page.get("pageprops", {}).get("wikibase_item")
            title = page.get("title", "").replace(" ", "_")
            if qid:
                title_to_qid[title] = qid
        time.sleep(0.08)
    return title_to_qid


def fetch_sparql_qids(query, label="SPARQL"):
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": query, "format": "json"})
    data = http_get_json(url, timeout=45)
    if not data:
        print(f"[WARN] {label} returned no data", file=sys.stderr)
        return []
    qids = []
    for row in data.get("results", {}).get("bindings", []):
        uri = row.get("item", {}).get("value", "")
        if "/Q" in uri:
            qids.append("Q" + uri.rsplit("/Q", 1)[1])
    print(f"[INFO] {label}: fetched {len(qids)} QIDs", file=sys.stderr)
    return qids


def fetch_wikidata_entities(qids):
    """Fetch labels, descriptions, sitelinks, and key claims in batches of 50."""
    entities = {}
    base = "https://www.wikidata.org/w/api.php"
    for i in range(0, len(qids), 50):
        batch = qids[i:i + 50]
        params = urllib.parse.urlencode({
            "action": "wbgetentities",
            "format": "json",
            "ids": "|".join(batch),
            "languages": "en|fr",
            "props": "labels|descriptions|sitelinks|claims",
        })
        data = http_get_json(f"{base}?{params}")
        if not data or "entities" not in data:
            continue
        for qid, ent in data["entities"].items():
            if "missing" not in ent:
                entities[qid] = ent
        time.sleep(0.08)
    return entities


def fetch_wiki_pageviews_and_desc(lang, titles):
    """Fetch 60-day total pageviews & short Wikipedia description in batches of 50."""
    result = {}
    base = f"https://{lang}.wikipedia.org/w/api.php"
    unique_titles = list(dict.fromkeys(t for t in titles if t))
    for i in range(0, len(unique_titles), 50):
        batch = unique_titles[i:i + 50]
        params = urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "prop": "pageviews|description",
            "pvipdays": "60",
            "redirects": "1",
            "titles": "|".join(batch),
        })
        data = http_get_json(f"{base}?{params}")
        if not data or "query" not in data:
            continue
        # Map normalized/redirected titles back to requested titles
        norm_map = {}
        for n in data["query"].get("normalized", []):
            norm_map[n["to"]] = n["from"]
        redir_map = {}
        for r in data["query"].get("redirects", []):
            redir_map[r["to"]] = r["from"]

        for page in data["query"].get("pages", {}).values():
            title = page.get("title", "")
            pv = page.get("pageviews", {}) or {}
            total_views = sum(v for v in pv.values() if isinstance(v, int))
            desc = page.get("description", "") or ""
            info = {"views": total_views, "desc": desc}
            result[title] = info
            if title in redir_map:
                result[redir_map[title]] = info
            if title in norm_map:
                result[norm_map[title]] = info
        time.sleep(0.08)
    return result


def get_claim_qids(ent, prop):
    out = set()
    for stmt in ent.get("claims", {}).get(prop, []):
        val = stmt.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(val, dict) and "id" in val:
            out.add(val["id"])
    return out


def classify_kind(ent):
    p31 = get_claim_qids(ent, "P31")
    if "Q5" in p31:
        return "person"
    fictional_classes = {
        "Q95074",     # fictional character
        "Q15632617",  # fictional human
        "Q15773317",  # television character
        "Q15773347",  # film character
        "Q1114461",   # comics character
        "Q1569167",   # video game character
        "Q3658341",   # literary character
        "Q80447738",  # anime character
        "Q15711870",  # animated character
        "Q4271324",   # mythical character
        "Q21070568",  # human who may be fictional
        "Q22988604",  # mythological Greek character
        "Q13002315",  # superhero
        "Q26401003",  # Pokémon species
    }
    if p31 & fictional_classes:
        return "fictional"
    return None


def classify_age(kind, ent, en_desc, fr_desc, sitelinks):
    if kind == "fictional":
        combined = f"{en_desc} {fr_desc}".lower()
        kids_fiction = (
            "disney", "pixar", "nintendo", "pokémon", "pokemon", "mario", "looney tunes",
            "fairy tale", "conte de fées", "cartoon", "dessin animé", "sesame street",
            "muppet", "harry potter", "star wars", "marvel", "dc comics", "superhero", "super-héros",
            "smurf", "schtroumpf", "asterix", "astérix", "tintin", "peanuts", "ghibli",
            "dreamworks", "toy story", "frozen", "winnie", "sponge", "comic book", "bande dessinée"
        )
        adult_fiction = ("game of thrones", "breaking bad", "sopranos", "deadpool", "hannibal", "horror", "slasher", "adult", "villain", "supervillain", "demon", "libertine", "antihero", "thriller")
        if any(w in combined for w in adult_fiction):
            return "family"
        if any(w in combined for w in kids_fiction):
            return "kids"
        return "family"

    occupations = get_claim_qids(ent, "P106")
    # Politicians / statesmen / diplomats -> mostly adults (unless global icon like Obama/De Gaulle)
    politician_qids = {"Q82955", "Q372436", "Q193391", "Q16533"}
    # Kids-friendly icons: scientists, inventors, astronauts, painters, composers, major athletes, pop stars
    kids_friendly_occ = {
        "Q901", "Q169470", "Q593644", "Q205375", "Q11631",  # scientist, physicist, chemist, inventor, astronaut
        "Q1028181", "Q36834", "Q937857", "Q3665646", "Q10833314",  # painter, composer, footballer, basketball, tennis
        "Q177220", "Q639669", "Q33999", "Q10800557"  # singer, musician, actor
    }
    military_qids = {"Q47064", "Q189290"}

    if occupations & military_qids:
        return "adults"
    if sitelinks >= 150 and (occupations & kids_friendly_occ) and not (occupations & politician_qids):
        return "kids"
    if occupations & politician_qids:
        if sitelinks >= 170:
            return "family"
        return "adults"
    if occupations & kids_friendly_occ:
        return "family"
    if sitelinks >= 120:
        return "family"
    return "adults"


def score_tiers(kind, ent, fr_views, en_views, has_frwiki, has_enwiki, sitelinks):
    citizenships = get_claim_qids(ent, "P27")
    occupations = get_claim_qids(ent, "P106")
    is_fr = "Q142" in citizenships or "Q31" in citizenships or "Q39" in citizenships  # FR / BE / CH francophone
    is_us = "Q30" in citizenships
    is_politician = "Q82955" in occupations

    # --- FR tier ---
    if not has_frwiki:
        fr_tier = "none"
    else:
        # Composite FR recognition score combining recent 60d traffic + timeless sitelinks
        fr_score = fr_views
        if is_fr:
            fr_score *= 1.55
        if kind == "fictional" and fr_views >= 8000:
            fr_score *= 1.6
        if sitelinks >= 160:
            fr_score = max(fr_score, 90000)
        elif sitelinks >= 110:
            fr_score = max(fr_score, 32000)
        elif sitelinks >= 75:
            fr_score = max(fr_score, 12000)

        # US-only domestic politicians need very high FR traffic to leave expert tier
        if is_us and is_politician and not is_fr and fr_views < 60000 and sitelinks < 150:
            if fr_views >= 12000:
                fr_tier = "expert"
            else:
                fr_tier = "none"
        elif fr_score >= 65000:
            fr_tier = "mainstream"
        elif fr_score >= 16000:
            fr_tier = "standard"
        elif fr_score >= 3500:
            fr_tier = "expert"
        else:
            fr_tier = "none"

    # --- US tier ---
    if not has_enwiki:
        us_tier = "none"
    else:
        us_score = en_views
        if is_us:
            us_score *= 1.5
        if kind == "fictional" and en_views >= 25000:
            us_score *= 1.5
        if sitelinks >= 170:
            us_score = max(us_score, 260000)
        elif sitelinks >= 120:
            us_score = max(us_score, 90000)
        elif sitelinks >= 80:
            us_score = max(us_score, 30000)

        # French-domestic politicians / local figures rarely cross over to US unless globally famous
        if is_fr and not is_us and en_views < 18000 and sitelinks < 90:
            us_tier = "none"
        elif is_fr and is_politician and not is_us and en_views < 55000 and sitelinks < 120:
            us_tier = "expert" if en_views >= 15000 else "none"
        elif us_score >= 220000:
            us_tier = "mainstream"
        elif us_score >= 55000:
            us_tier = "standard"
        elif us_score >= 14000:
            us_tier = "expert"
        else:
            us_tier = "none"

    return fr_tier, us_tier


def fetch_vital_people_titles():
    """Fetch timeless global biographical icons from Wikipedia Vital Articles Level 4 (FR Personnalités)."""
    url_fr = "https://fr.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "parse",
        "format": "json",
        "page": "Wikipédia:Articles_vitaux/Niveau/4/Personnalités",
        "prop": "links",
    })
    data_fr = http_get_json(url_fr, timeout=30)
    links_fr = [
        l["*"].replace(" ", "_")
        for l in (data_fr or {}).get("parse", {}).get("links", [])
        if l.get("ns") == 0 and "exists" in l
    ]
    print(f"[INFO] Vital People links fetched: {len(links_fr)}", file=sys.stderr)
    return links_fr[:1200]


def main():
    print("[1/6] Fetching FR & EN Wikipedia multi-month topviews...", file=sys.stderr)
    months = [(2025, 1), (2025, 4), (2025, 7), (2025, 10), (2024, 6), (2024, 11)]
    fr_top = fetch_topview_titles("fr.wikipedia", months)
    en_top = fetch_topview_titles("en.wikipedia", months)

    top_fr_titles = [t for t, _ in sorted(fr_top.items(), key=lambda kv: -kv[1])[:950]]
    top_en_titles = [t for t, _ in sorted(en_top.items(), key=lambda kv: -kv[1])[:950]]
    vital_en_titles = fetch_vital_people_titles()
    print(f"    Got {len(top_fr_titles)} FR top, {len(top_en_titles)} EN top, {len(vital_en_titles)} Vital People.", file=sys.stderr)

    print("[2/6] Resolving titles to Wikidata QIDs...", file=sys.stderr)
    fr_qids = resolve_titles_to_qids("fr", top_fr_titles)
    en_qids = resolve_titles_to_qids("en", list(dict.fromkeys([*top_en_titles, *vital_en_titles])))

    print("[3/6] Querying Wikidata SPARQL for iconic fictional characters...", file=sys.stderr)
    sparql_fictional = """
    SELECT ?item WHERE {
      VALUES ?cls { wd:Q95074 wd:Q15632617 wd:Q1114461 wd:Q15711870 wd:Q1569167 wd:Q3658341 }
      ?item wdt:P31 ?cls .
      ?item wikibase:sitelinks ?sl .
      FILTER(?sl >= 25)
    }
    ORDER BY DESC(?sl)
    LIMIT 450
    """
    iconic_fictional_qids = fetch_sparql_qids(sparql_fictional, "Iconic fictional characters")
    iconic_human_qids = []

    curated_by_qid = {}
    for seed in CURATED_SEEDS:
        if seed["qid"] not in curated_by_qid:
            curated_by_qid[seed["qid"]] = seed

    all_qids = list(dict.fromkeys([
        *curated_by_qid.keys(),
        *iconic_fictional_qids,
        *iconic_human_qids,
        *fr_qids.values(),
        *en_qids.values(),
    ]))
    all_qids = [q for q in all_qids if q not in BLOCKED_QIDS]
    print(f"[4/6] Fetching Wikidata entity metadata for {len(all_qids)} candidate QIDs...", file=sys.stderr)
    entities = fetch_wikidata_entities(all_qids)

    # Filter to humans + fictional characters (plus any curated override)
    valid_qids = []
    fr_wiki_titles = []
    en_wiki_titles = []
    meta_by_qid = {}

    for qid in all_qids:
        ent = entities.get(qid)
        seed = curated_by_qid.get(qid)
        if not ent and not seed:
            continue
        kind = (seed.get("kind") if seed else None) or (classify_kind(ent) if ent else None)
        if kind not in ("person", "fictional"):
            continue

        sitelinks_obj = ent.get("sitelinks", {}) if ent else {}
        fr_site = sitelinks_obj.get("frwiki", {}).get("title")
        en_site = sitelinks_obj.get("enwiki", {}).get("title")
        if not fr_site and not en_site and not seed:
            continue

        labels = ent.get("labels", {}) if ent else {}
        descs = ent.get("descriptions", {}) if ent else {}
        en_name = (seed.get("name_en") if seed else None) or labels.get("en", {}).get("value") or clean_title(en_site) or labels.get("fr", {}).get("value") or clean_title(fr_site)
        fr_name = (seed.get("name_fr") if seed else None) or labels.get("fr", {}).get("value") or clean_title(fr_site) or en_name
        en_desc = (seed.get("hint_en") if seed else None) or descs.get("en", {}).get("value", "")
        fr_desc = (seed.get("hint_fr") if seed else None) or descs.get("fr", {}).get("value", "")

        if not en_name or not fr_name:
            continue

        # Hygiene blocklist check (curated seeds bypass generic substring triggers)
        if not seed:
            combined_check = f"{en_name} {fr_name} {en_desc} {fr_desc}"
            if BLOCKLIST_RE.search(combined_check):
                continue
            # Filter out overly long names or titles with numbers/colons
            if len(en_name) > 42 or len(fr_name) > 42 or ":" in en_name or ":" in fr_name:
                continue

        valid_qids.append(qid)
        if fr_site:
            fr_wiki_titles.append(fr_site)
        if en_site:
            en_wiki_titles.append(en_site)
        meta_by_qid[qid] = {
            "ent": ent,
            "seed": seed,
            "kind": kind,
            "fr_site": fr_site,
            "en_site": en_site,
            "sitelinks": len(sitelinks_obj),
            "en_name": clean_title(en_name),
            "fr_name": clean_title(fr_name),
            "en_desc": en_desc,
            "fr_desc": fr_desc,
        }

    print(f"[5/6] Fetching 60-day FR ({len(fr_wiki_titles)}) & EN ({len(en_wiki_titles)}) Wikipedia pageviews...", file=sys.stderr)
    fr_pv = fetch_wiki_pageviews_and_desc("fr", fr_wiki_titles)
    en_pv = fetch_wiki_pageviews_and_desc("en", en_wiki_titles)

    print("[6/6] Scoring, calibrating, and deduplicating final database...", file=sys.stderr)
    entries = []
    seen_names = set()

    for qid in valid_qids:
        m = meta_by_qid[qid]
        seed = m["seed"]
        fr_info = fr_pv.get(m["fr_site"], {}) if m["fr_site"] else {}
        en_info = en_pv.get(m["en_site"], {}) if m["en_site"] else {}

        fr_views = fr_info.get("views", 0)
        en_views = en_info.get("views", 0)

        en_hint = clean_hint((seed.get("hint_en") if seed else None) or en_info.get("desc") or m["en_desc"])
        fr_hint = clean_hint((seed.get("hint_fr") if seed else None) or fr_info.get("desc") or m["fr_desc"])

        if not seed and BLOCKLIST_RE.search(f"{en_hint} {fr_hint}"):
            continue

        fr_tier, us_tier = score_tiers(
            m["kind"],
            m["ent"] or {},
            fr_views,
            en_views,
            bool(m["fr_site"]),
            bool(m["en_site"]),
            m["sitelinks"],
        )
        if seed:
            fr_tier = seed.get("fr", fr_tier)
            us_tier = seed.get("us", us_tier)

        if fr_tier == "none" and us_tier == "none":
            continue

        age = (seed.get("age") if seed else None) or classify_age(m["kind"], m["ent"] or {}, en_hint, fr_hint, m["sitelinks"])

        # Deduplicate by lowercase primary name
        name_key = m["en_name"].lower()
        if name_key in seen_names:
            continue
        seen_names.add(name_key)

        entries.append({
            "id": qid,
            "kind": m["kind"],
            "name": {"en": m["en_name"], "fr": m["fr_name"]},
            "hint": {"en": en_hint or fr_hint, "fr": fr_hint or en_hint},
            "age": age,
            "fr": fr_tier,
            "us": us_tier,
            "_rank": (1 if seed else 0, max(fr_views, en_views // 3) + m["sitelinks"] * 400),
        })

    # Sort by cultural salience and keep top ~2200 crisp entries
    entries.sort(key=lambda e: e["_rank"], reverse=True)
    entries = entries[:2200]
    for e in entries:
        e.pop("_rank", None)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "meta": {
            "source": "Wikidata (CC0 1.0) & Wikimedia Wikipedia Pageviews",
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "count": len(entries),
        },
        "entries": entries,
    }
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Print coverage summary matrix
    print(f"\nWrote {len(entries)} entries to {OUT_PATH} ({OUT_PATH.stat().st_size / 1024:.1f} KB)", file=sys.stderr)
    for kind in ("person", "fictional"):
        print(f"  kind={kind}: {sum(1 for e in entries if e['kind'] == kind)}", file=sys.stderr)
    for age in ("kids", "family", "adults"):
        print(f"  age={age}: {sum(1 for e in entries if e['age'] == age)}", file=sys.stderr)
    for label, fn in [
        ("FR mainstream", lambda e: e["fr"] == "mainstream"),
        ("FR <= standard", lambda e: e["fr"] in ("mainstream", "standard")),
        ("US mainstream", lambda e: e["us"] == "mainstream"),
        ("US <= standard", lambda e: e["us"] in ("mainstream", "standard")),
        ("Shared mainstream", lambda e: e["fr"] == "mainstream" and e["us"] == "mainstream"),
        ("Shared <= standard", lambda e: e["fr"] in ("mainstream", "standard") and e["us"] in ("mainstream", "standard")),
    ]:
        print(f"  {label}: {sum(1 for e in entries if fn(e))}", file=sys.stderr)


if __name__ == "__main__":
    main()
