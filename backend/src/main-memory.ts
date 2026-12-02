// Point d'entrée de démonstration : lance l'API avec un MongoDB en mémoire (aucun Docker requis)
// et active la simulation de panne (en-tête X-Simulate-Failure) pour tester le scénario E.
process.env.MONGO_IN_MEMORY = 'true';
process.env.PAYMENT_FAILURE_SIMULATION ??= 'true';
await import('./main.js');
