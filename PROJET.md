TEST TECHNIQUE DE RECRUTEMENT
Développement d'un mini-système de paiement
Durée indicative : 2 heures
Date de remise : 02 décembre 2026, avant 23h30
1. Contexte
Dans le cadre du développement de nos solutions de paiement, nous souhaitons évaluer votre capacité à concevoir et développer un système simple permettant de gérer des opérations financières.
L'objectif de cet exercice est de mettre en pratique vos compétences en développement, votre compréhension des contraintes liées aux opérations financières et votre capacité à produire une solution fiable.
2. Travail demandé
Vous devez concevoir et développer une application permettant à des utilisateurs disposant d'un compte et d'un solde de réaliser des paiements.
L'application devra permettre de :
Créer ou initialiser un utilisateur avec un solde.
Effectuer un paiement à partir du solde disponible d'un utilisateur.
Consulter les informations d'un paiement à partir de sa référence.
Consulter l'historique des paiements d'un utilisateur.
Consulter le solde disponible d'un utilisateur.
3. Règles de gestion
Votre solution devra respecter les règles suivantes :
Un utilisateur ne peut pas effectuer un paiement supérieur à son solde disponible.
Un paiement doit posséder une référence unique.
Une même demande de paiement ne doit pas entraîner plusieurs débits.
Plusieurs demandes de paiement peuvent être reçues simultanément.
Le solde d'un utilisateur ne doit jamais devenir négatif.
Chaque paiement doit disposer d'un statut permettant de suivre son évolution.
Une erreur survenue pendant le traitement d'un paiement ne doit pas laisser les données dans un état incohérent.
Les montants doivent être manipulés avec une précision adaptée aux opérations financières.
4. Scénarios à prendre en compte
Votre application devra notamment permettre de gérer les situations suivantes :
Scénario A : Paiement normal
Un utilisateur dispose de 100 000 FCFA et effectue un paiement de 30 000 FCFA.
Le paiement doit être correctement enregistré et le solde mis à jour.
Scénario B : Solde insuffisant
Un utilisateur dispose de 20 000 FCFA et tente d'effectuer un paiement de 35 000 FCFA.
Le système doit gérer correctement cette situation.
Scénario C : Demande répétée
Un utilisateur soumet plusieurs fois la même demande de paiement.
Le système doit éviter qu'une répétition de cette demande entraîne plusieurs débits.
Scénario D : Demandes simultanées
Un utilisateur dispose de 100 000 FCFA et reçoit simultanément deux demandes de paiement : 80 000 FCFA et 50 000 FCFA.
Le système doit garantir la cohérence du solde et des opérations.
Scénario E : Erreur pendant le traitement
Une erreur survient pendant l'exécution d'un paiement.
Le système doit gérer cette situation sans compromettre la cohérence des données.
5. Contraintes techniques
Le choix du langage de programmation est libre.
Le choix du framework est libre.
Le choix du système de stockage est libre.
L'utilisation d'une base de données n'est pas obligatoire.
L'architecture et l'organisation du code sont laissées à votre appréciation.
L'utilisation d'outils d'intelligence artificielle est autorisée.
6. Livrables attendus
Vous devez fournir :
Le code source complet de votre application.
Un fichier README contenant les instructions d'installation et d'exécution.
Les instructions permettant de tester les principales fonctionnalités.
Des tests automatisés permettant de vérifier les principaux scénarios.
Une courte documentation présentant le fonctionnement général de votre solution et les choix techniques effectués.
7. Modalités de remise
Le temps de réalisation recommandé est de 2 heures à compter du démarrage du test.
Le travail devra être transmis au plus tard le 02 décembre 2026 à 23h30.
Tout retard devra être signalé et justifié.


Bonne chance !
