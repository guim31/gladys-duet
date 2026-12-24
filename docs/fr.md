# Duet3D

Suivez dans Gladys vos imprimantes 3D à carte **Duet** (RepRapFirmware 3) :
état, progression, couche, températures de chaque buse, du plateau et du
caisson, et déclencheurs de scène en fin d'impression ou sur arrêt d'urgence.
Tout reste sur votre réseau local : Gladys parle directement à la carte, par
la même API HTTP que son interface web (Duet Web Control).

**Développée sans le matériel : vos retours sont les bienvenus.**
L'intégration a été construite à partir des sources de RepRapFirmware et de
Duet Software Framework et de leur modèle objet, et testée contre un
simulateur qui répond comme les deux modes de la carte. Elle n'a pas encore
été essayée sur une vraie imprimante : dites-nous sur le forum Gladys comment
elle se comporte chez vous.

## Prérequis

- Gladys Assistant 5.1 ou plus récent.
- Une imprimante à carte Duet sous **RepRapFirmware 3** (3.4 ou plus
  conseillé) : Duet 2 WiFi ou Ethernet, Duet 3 Mini 5+, Duet 3 MB6HC ou
  MB6XD, en mode **autonome** (la carte sert elle-même Duet Web Control) ou en
  **mode SBC** (un Raspberry Pi sous Duet Software Framework).
- La carte joignable depuis la machine Gladys (même réseau, ou routé). Si vous
  ouvrez Duet Web Control dans un navigateur, l'intégration y accède aussi.

## Configuration

1. Notez l'adresse que vous tapez dans votre navigateur pour ouvrir Duet Web
   Control, par exemple `192.168.1.50`. Une adresse IP fixe (une réservation
   DHCP dans votre box) évite de perdre l'imprimante plus tard.
2. Dans Gladys, ouvrez l'onglet **Configuration** de l'intégration.
3. Dans **Adresse de la Duet**, saisissez cette adresse (un port est accepté :
   `192.168.1.50:8080`). Préférez une adresse IP : les noms `duet.local` ne
   sont pas résolus dans le conteneur de l'intégration.
4. **Mot de passe** : seulement si vous en avez défini un avec `M551` dans
   `config.g` (ou dans DSF). Sinon, laissez-le vide.
5. Une deuxième ou une troisième imprimante : remplissez **Imprimante 2** et
   **Imprimante 3** de la même façon.
6. **Autoriser pause, reprise et annulation** : désactivé par défaut.
   Activez-le pour mettre en pause, reprendre ou annuler une impression depuis
   le tableau de bord et les scènes.
7. **Langue** fixe la langue des noms de fonctionnalités et des textes créés
   par l'intégration (français par défaut). Les noms des fonctionnalités sont
   fixés à l'ajout de l'appareil dans Gladys.
8. Enregistrez. Le statut de l'écran Configuration passe à connecté après la
   première réponse de la carte. **Tester la connexion** indique la carte, la
   version du firmware et le mode trouvé.

Ajoutez ensuite l'imprimante depuis l'onglet **Découverte**. L'intégration
trouve le mode toute seule (autonome ou SBC).

## L'appareil imprimante

Un appareil par imprimante, nommé d'après le nom de machine défini par `M550`
(affiché en haut de Duet Web Control). L'intégration lit la carte toutes les
5 secondes : une requête légère en mode autonome (seulement les valeurs qui
changent souvent), qui garde aussi sa session web ouverte. Une carte qui ne
répond pas est réessayée toutes les 30 secondes, et une réponse manquée est
tolérée (une Duet 2 WiFi en perd une de temps en temps).

| Fonctionnalité         | Ce qu'elle affiche                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| État                   | Au repos, Occupée, Impression, Mise en pause, En pause, Reprise, Annulation, Simulation, Arrêt d'urgence, Hors tension, Imprimante injoignable, Mot de passe refusé |
| Fichier                | Le fichier en cours d'impression (`benchy.gcode`), ou « Aucun fichier »                                                                                             |
| Progression            | Pourcentage du fichier lu (0 sans impression)                                                                                                                       |
| Temps écoulé           | En minutes                                                                                                                                                          |
| Temps restant          | Estimé par le firmware, en minutes : d'abord l'estimation du trancheur, puis celles du filament et du fichier (0 sans impression)                                   |
| Couche                 | La couche en cours d'impression                                                                                                                                     |
| Buse, Plateau, Caisson | Températures, en degrés entiers. Une buse par outil (`Buse T0`, `Buse T1`… sur une imprimante à plusieurs outils) ; plateau et caisson s'ils sont configurés        |
| … (consigne)           | La consigne que vise la chauffe (température active ou de veille), 0 quand elle est éteinte ; en lecture seule                                                      |
| Pause, Reprise         | Boutons poussoirs, seulement si les commandes sont autorisées                                                                                                       |

Il n'y a volontairement pas de bouton **annuler** sur l'appareil : un appui
sans confirmation gâcherait une impression. L'annulation est proposée par le
widget (avec confirmation) et par les scènes. Les températures et consignes
sont en lecture seule, et l'intégration n'envoie **aucune commande de
chauffe** : une chauffe ne peut jamais être allumée depuis Gladys, ni par
HomeKit, Alexa ou Google. Ce sont des « températures d'appareil » pour Gladys,
elles ne comptent donc jamais dans la température de la pièce.

Quand les commandes sont activées ou désactivées, ou qu'un outil, le plateau
ou le caisson apparaît, Gladys propose de mettre à jour l'appareil dans
l'onglet **Découverte**.

## Widget du tableau de bord

Ajoutez le widget **Imprimante 3D** à un tableau de bord et choisissez
l'imprimante dans ses réglages. Il affiche :

- la jauge de progression, le temps restant, les températures de la première
  buse et du plateau (en direct) ;
- l'état, le message qu'attend l'imprimante (une boîte de dialogue, `M117`),
  le fichier, la couche (`12 / 48`), le temps écoulé, l'heure de fin prévue,
  les consignes actives ;
- si les commandes sont autorisées, les boutons utiles du moment : **Pause**
  pendant une impression, **Reprendre** et **Annuler** (avec confirmation)
  une fois en pause. RepRapFirmware n'annule qu'une impression en pause. Le
  réglage **Afficher les boutons pause, reprise et annulation** les masque sur
  un tableau de bord donné.

## Déclencheurs de scène

Dans la catégorie **Intégrations** de l'éditeur de scènes. Chacun peut être
limité à une imprimante.

- **Impression démarrée** — variables : nom de l'imprimante, fichier.
- **Impression en pause** — depuis l'imprimante, Duet Web Control, un capteur
  de filament ou Gladys. Variables : nom de l'imprimante, fichier, temps
  écoulé, message de l'imprimante.
- **Impression terminée** — variables : nom de l'imprimante, fichier, durée
  d'impression (en texte, comme `1 h 05 min`, et en minutes).
- **Impression annulée ou interrompue** — peut être limité à un motif :
  annulée (par quelqu'un ; en mode
  autonome, aussi un `abort` dans le fichier, que le firmware ne distingue pas), interrompue (arrêt d'urgence, redémarrage de la
  carte). Variables : nom de l'imprimante, fichier, durée d'impression, motif.
- **Arrêt d'urgence ou défaut de chauffe** — la carte s'est arrêtée en urgence
  (`M112`, bouton d'arrêt d'urgence), ou une chauffe est passée en défaut, en
  impression ou non. Peut être limité à un motif. Variables : nom de
  l'imprimante, fichier, motif, description (« Défaut de chauffe : Plateau »).

Les variables se lisent dans les actions suivantes avec, par exemple,
`{{triggerEvent.data.file}}` et `{{triggerEvent.data.duration}}`.

## Actions de scène

- **Mettre en pause, reprendre ou annuler une impression** — demande
  **Autoriser pause, reprise et annulation**. Envoie `M25`, `M24` ou `M0`, les
  codes de Duet Web Control : vos macros `pause.g`, `resume.g` et `cancel.g`
  s'exécutent comme d'habitude. Renvoie **Appliquée** : false s'il n'y avait
  rien à mettre en pause ou à reprendre (la scène continue). Seule une
  impression en pause s'annule, et l'annulation est définitive.
- **Lire l'état de l'imprimante** — renvoie une **Phrase** toute prête à
  envoyer ou à dire (« Voron : Impression, benchy.gcode, 37 %, encore 1 h
  05 min. »), et les valeurs à tester dans les actions suivantes : état
  (`printing`, `paused`, `idle`…), état tel qu'affiché, fichier, progression,
  temps restant en minutes.

## Exemples de scènes

- **Impression terminée → notification** : déclencheur Impression terminée,
  action « Envoyer un message » :
  `{{triggerEvent.data.file}} terminé en {{triggerEvent.data.duration}}`.
- **Fin de filament → prévenir quelqu'un** : déclencheur Impression en pause,
  action « Envoyer un message » :
  `L'imprimante s'est mise en pause : {{triggerEvent.data.message}}`.
- **Défaut de chauffe → couper le courant** : déclencheur Arrêt d'urgence ou
  défaut de chauffe, puis éteindre la prise connectée de l'imprimante.
- **Où en est mon impression ?** : une action « Lire l'état de l'imprimante »,
  puis « Envoyer un message » avec sa phrase, sur un bouton ou toutes les
  heures pendant une impression.

## Dépannage

- **La Duet ne répond pas** : ouvrez Duet Web Control depuis un navigateur du
  même réseau, avec la même adresse. Préférez une adresse IP à un nom
  `.local`.
- **Mot de passe refusé** : c'est celui de `M551` dans `config.g` (mode
  autonome) ou celui de DSF (mode SBC). Sans `M551`, laissez le champ vide.
- **Plus de session HTTP libre** : une carte autonome accepte 8 sessions web à
  la fois. Fermez les onglets Duet Web Control restés ouverts sur d'autres
  appareils.
- **Aucune Duet sous RepRapFirmware 3 à cette adresse** : RepRapFirmware 2
  n'a pas de modèle objet et n'est pas pris en charge ; vérifiez l'adresse.
- **Les valeurs bougent lentement** : la carte est lue toutes les 5 secondes ;
  un état plus court peut passer inaperçu.
- Logs : dans la page de l'intégration de Gladys, ou `docker logs` sur l'hôte.
  `LOG_LEVEL=debug` montre le détail. Le mot de passe n'apparaît jamais dans
  les logs. Une carte qui journalise ses événements (`M929`) écrit une ligne
  quand l'intégration se connecte : au démarrage, et après une période où la
  carte était injoignable.

## Limites

- Jusqu'à trois imprimantes.
- Pas d'envoi de fichier, pas de lancement d'impression depuis Gladys, pas de
  commande de température ni de G-code, pas de webcam, pas de vignettes.
- Avec plusieurs chauffes sur un même outil, la première est affichée.
- Une commande compte comme faite quand l'imprimante affiche l'état qu'elle
  entraîne (mise en pause, reprise, annulation) : si cela prend plus de
  5 secondes, Gladys affiche une erreur, même si l'imprimante agit ensuite.
- Une session de la carte reste occupée tant que l'intégration tourne (8 au
  plus en mode autonome).
- Développée sans le matériel : vos retours sont les bienvenus.
- Non affiliée à Duet3D Ltd. Duet et Duet3D sont des marques de Duet3D Ltd.
