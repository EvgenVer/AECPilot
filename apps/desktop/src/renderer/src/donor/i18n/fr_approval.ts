/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/i18n/fr_approval.ts
 * Commit:  0d1146454c1f98757ec420f14ab480c29dc8367e (v1.0.3)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
import type { ApprovalCopy } from './types_approval'

export const frApproval: Partial<ApprovalCopy> = {
  gatewayDisconnected: "La Gateway Hermes n'est pas connectée",
  sendFailed: "Impossible d'envoyer la réponse d'approbation",
  reconnect: 'Se reconnecter',
  timedOutSystemLine:
    "Le délai d'approbation a expiré — la commande n'a pas été exécutée. Demandez à Hermes de réessayer ou augmentez la limite dans Paramètres → Sécurité → Délai d'approbation.",
  openSafetySettings: 'Ouvrir les paramètres de sécurité',
  run: 'Exécuter',
  command: 'Commande',
  moreOptions: "Plus d'options d'approbation",
  allowSession: 'Autoriser cette session',
  alwaysAllowMenu: 'Toujours autoriser…',
  jumpToApproval: 'Approbation requise',
  reject: 'Rejeter',
  alwaysTitle: 'Toujours autoriser cette commande ?',
  alwaysDescription: pattern =>
    `Cela ajoute le motif « ${pattern} » à votre liste d'autorisation permanente (~/.hermes/config.yaml). Hermes ne redemandera plus pour ce type de commande — que ce soit dans cette session ou dans une session future.`,
  alwaysAllow: 'Toujours autoriser',
  deny: 'Refuser',
  allow: 'Autoriser',
  allowHint: 'Jusqu’à la désactivation du bac à sable',
  denyReason: 'Motif du refus',
  denyReasonPlaceholder: 'Dites à Hermes pourquoi (facultatif)',
  access: {
    title: 'Accès au dossier',
    readOnly: 'Lecture seule',
    readWrite: 'Lecture et écriture',
    timedOut: folder =>
      `Le délai de la demande a expiré — l'accès au dossier ${folder} n'a pas été accordé. Demandez à Hermes de réessayer.`,
    alwaysTitle: 'Toujours autoriser ce dossier ?',
    alwaysDescription: 'Le dossier est ajouté au bac à sable de ce profil. Hermes ne le redemandera dans aucun chat.'
  },
  network: {
    title: 'Accès au site',
    timedOut: site =>
      `Le délai de la demande a expiré — l'accès à ${site} n'a pas été accordé. Demandez à Hermes de réessayer.`,
    alwaysTitle: 'Toujours autoriser ce site ?',
    alwaysDescription: 'Le site est ajouté aux sites autorisés de ce profil. Hermes ne le redemandera dans aucun chat.'
  },
  device: {
    title: 'Exécuter sur votre ordinateur ?',
    allowOnce: 'Autoriser une fois',
    allowSession: 'Autoriser pour ce chat',
    deny: 'Refuser',
    badge: 'Votre ordinateur',
    badgeHint: 'Exécuté sur votre ordinateur, pas sur la machine de l’agent.',
    sendFailed: 'Impossible d’envoyer votre réponse'
  }
}
