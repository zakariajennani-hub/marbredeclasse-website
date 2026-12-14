
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import "./ChairsPage.css";

import {
  trackViewContent,
  trackAddToCart,
  trackInitiateCheckout,
} from "../utils/metaPixel";

const chairModels = [
  { id: "andromeda", name: "Andromeda", price: 678 },
  { id: "sombrero", name: "Sombrero", price: 1690 },
  { id: "sunflower", name: "Sunflower", price: 850 },
  { id: "black-eye", name: "Black Eye", price: 890 },
  { id: "triangulum", name: "Triangulum", price: 950 },
];

const chairUsages = [
  {
    file: "salle-a-manger.webp",
    label: "Salle à manger",
  },
  {
    file: "salon.webp",
    label: "Salon",
  },
  {
    file: "cafe-restaurant.webp",
    label: "Café & Restaurant",
  },
  {
    file: "bureau.webp",
    label: "Bureau",
  },
  {
    file: "coiffeuse.webp",
    label: "Coiffeuse",
  },
];

const reviews = [
  {
    name: "سلمى من الرباط",
    text: "التوصيل كان ممتازًا والكرسي وصل في حالة جيدة جدًا.",
  },
  {
    name: "أمين من الدار البيضاء",
    text: "جودة الكرسي أفضل من المتوقع والتصميم أنيق جدًا.",
  },
  {
    name: "نادية من تمارة",
    text: "الثوب جميل ومريح ويظهر بجودة عالية.",
  },
];

function getChairMainImage(chairId) {
  return `/images/chairs/${chairId}/${chairId}-6.png`;
}

function getGalleryImages(chairId) {
  return [
    `/images/chairs/${chairId}/gallery/1.jpeg`,
    `/images/chairs/${chairId}/gallery/2.jpeg`,
    `/images/chairs/${chairId}/gallery/3.jpeg`,
    `/images/chairs/${chairId}/gallery/4.jpeg`,
  ];
}

export default function ChairsPage() {
  const { chairId } = useParams();
  const navigate = useNavigate();

  const usagesRef = useRef(null);

  const selectedChair =
    chairModels.find((chair) => chair.id === chairId) ||
    chairModels[0];

  const isAndromeda = selectedChair.id === "andromeda";

  const galleryImages = getGalleryImages(selectedChair.id);

  const [quantity, setQuantity] = useState(1);

  const [galleryIndex, setGalleryIndex] = useState(0);

  const [mainImage, setMainImage] = useState(
    getChairMainImage(selectedChair.id)
  );

  const [usageAtEnd, setUsageAtEnd] = useState(false);

  const total = useMemo(
    () => selectedChair.price * quantity,
    [selectedChair.price, quantity]
  );

  useEffect(() => {
    setGalleryIndex(0);
    setMainImage(getChairMainImage(selectedChair.id));
    setUsageAtEnd(false);

    trackViewContent({
      productName: `Chaise ${selectedChair.name}`,
      productId: selectedChair.id,
      category: "Chaise",
      value: selectedChair.price,
    });
  }, [
    selectedChair.id,
    selectedChair.name,
    selectedChair.price,
  ]);

  function selectGalleryImage(image, index) {
    setGalleryIndex(index);
    setMainImage(image);
  }

  function handleUsagesScroll() {
    const gallery = usagesRef.current;

    if (!gallery) return;

    const atEnd =
      gallery.scrollLeft + gallery.clientWidth >=
      gallery.scrollWidth - 5;

    setUsageAtEnd(atEnd);
  }

  function scrollUsages() {
    const gallery = usagesRef.current;

    if (!gallery) return;

    const card = gallery.querySelector(".chair-usage-card");

    const scrollAmount = card
      ? card.getBoundingClientRect().width + 10
      : gallery.clientWidth / 2;

    if (usageAtEnd) {
      gallery.scrollTo({
        left: 0,
        behavior: "smooth",
      });
    } else {
      gallery.scrollBy({
        left: scrollAmount,
        behavior: "smooth",
      });
    }
  }

  function handleBuy() {
    const order = {
      orderType: "chair",
      mode: "chair",
      category: "Chaise",
      productId: selectedChair.id,
      productName: `Chaise ${selectedChair.name}`,
      color: isAndromeda
        ? "Beige"
        : "À confirmer sur WhatsApp",
      colorId: isAndromeda ? 6 : null,
      quantity,
      unitPrice: selectedChair.price,
      total,
      totalPrice: total,
      totals: { finalTotal: total },
      image: getChairMainImage(selectedChair.id),
      sourcePage: `/chaises/${selectedChair.id}`,
    };

    trackAddToCart({
      value: total,
      productName: `Chaise ${selectedChair.name}`,
      productId: selectedChair.id,
      quantity,
      category: "Chaise",
    });

    trackInitiateCheckout({
      value: total,
      itemsCount: quantity,
      source: "Chaise",
    });

    localStorage.setItem(
      "marbre_devis_order",
      JSON.stringify(order)
    );

    localStorage.removeItem("vasqueOrder");
    navigate("/devis");
  }

  return (
    <main className="chairs-page">

      {/* Navigation */}

      <nav className="breadcrumb">
        <span onClick={() => navigate("/")}>
          Accueil
        </span>

        <span className="separator">›</span>

        <span onClick={() => navigate("/chaises")}>
          Chaises
        </span>

        <span className="separator">›</span>

        <strong>{selectedChair.name}</strong>
      </nav>

      {/* Titre */}

      <section className="chairs-hero">
        <h1>Chaise {selectedChair.name}</h1>
      </section>

      {/* Configuration du produit */}

      <section className="chairs-config">

        <div className="chair-preview">

          {/* Image principale */}

          <div className="chair-stage">
            <img
              src={mainImage}
              alt={`Chaise ${selectedChair.name}`}
            />

            {isAndromeda && (
              <span className="fabric-badge">
                Beige
              </span>
            )}
          </div>

          {/* Galerie principale */}

          <div className="gallery-dots">
            {galleryImages.map((image, index) => (
              <button
                key={image}
                type="button"
                className={
                  galleryIndex === index ? "active" : ""
                }
                onClick={() =>
                  selectGalleryImage(image, index)
                }
                aria-label={`Image ${index + 1}`}
              />
            ))}
          </div>

          {/* Galerie des usages */}

          {isAndromeda && (
            <section className="chair-usages">

              <h2>Une chaise, plusieurs univers</h2>

              <div className="chair-usages-hint">

                <span>Découvrez les 5 univers</span>

                <button
                  type="button"
                  className="chair-swipe-indicator"
                  onClick={scrollUsages}
                  aria-label={
                    usageAtEnd
                      ? "Revenir au début"
                      : "Voir les autres univers"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    padding: 0,
                    cursor: "pointer",
                    font: "inherit",
                    color: "#9c782d",
                  }}
                >
                  {usageAtEnd
                    ? "Revoir"
                    : "Faites défiler"}

                  <span className="chair-swipe-arrow">
                    {usageAtEnd ? "←" : "→"}
                  </span>
                </button>

              </div>

              <div
                className="chair-usages-grid"
                ref={usagesRef}
                onScroll={handleUsagesScroll}
                tabIndex={0}
                aria-label="Les cinq univers de la chaise Andromeda"
              >

                {chairUsages.map(
                  ({ file, label }, index) => {

                    const image =
                      `/images/chairs/andromeda/usages/${file}`;

                    return (
                      <div
                        key={file}
                        className="chair-usage-card"
                      >

                        <img
                          src={image}
                          alt={`Chaise Andromeda — ${label}`}
                          loading="lazy"
                          decoding="async"
                        />

                        <span className="chair-usage-label">

                          <small>
                            {String(index + 1).padStart(
                              2,
                              "0"
                            )}
                          </small>

                          {label}

                        </span>

                      </div>
                    );
                  }
                )}

              </div>

            </section>
          )}

        </div>

        {/* Panneau de commande */}

        <div className="chair-panel">

          {/* Quantité */}

          <div className="quantity-box">

            <span>Quantité</span>

            <div>

              <button
                type="button"
                onClick={() =>
                  setQuantity((previous) =>
                    Math.max(1, previous - 1)
                  )
                }
                aria-label="Diminuer la quantité"
              >
                -
              </button>

              <strong>{quantity}</strong>

              <button
                type="button"
                onClick={() =>
                  setQuantity((previous) => previous + 1)
                }
                aria-label="Augmenter la quantité"
              >
                +
              </button>

            </div>

          </div>

          {/* Prix */}

          <div className="total-card">

            <p>
              Prix unitaire :{" "}
              {selectedChair.price.toLocaleString("fr-FR")} DH
            </p>

            <h3>
              Total : {total.toLocaleString("fr-FR")} DH
            </h3>

          </div>

          {/* Couleur disponible */}

          {isAndromeda ? (

            <div
              className="chair-color-notice"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                background: "#f6f1e8",
                border: "1px solid #e8dfd0",
                borderRadius: "18px",
                padding: "16px",
                marginTop: "18px",
              }}
            >

              <span
                className="chair-color-dot"
                style={{
                  display: "block",
                  width: "26px",
                  height: "26px",
                  minWidth: "26px",
                  background: "#dfcbb1",
                  border: "2px solid #fff",
                  borderRadius: "50%",
                  boxShadow: "0 0 0 1px #cbb99f",
                }}
              />

              <div>

                <strong
                  style={{
                    display: "block",
                    fontSize: "14px",
                  }}
                >
                  Couleur : Beige
                </strong>

                <span
                  style={{
                    display: "block",
                    fontSize: "12px",
                    color: "#6d6458",
                    marginTop: "4px",
                  }}
                >
                  Disponible uniquement en beige.
                </span>

              </div>

            </div>

          ) : (

            <div className="image-selector-block">

              <div className="temporary-color-box">

                <h3>Couleur du tissu</h3>

                <p>
                  Disponible en plusieurs couleurs sur commande.
                  <br />
                  Notre équipe confirmera avec vous la couleur
                  souhaitée sur WhatsApp.
                </p>

              </div>

            </div>

          )}

          {/* Bouton d'achat */}

          <button
            type="button"
            className="main-cta"
            onClick={handleBuy}
          >
            Acheter
          </button>

          {/* Description */}

          {isAndromeda && (
            <p className="chair-description">
              Chaise design en bouclette texturée résistante
              aux taches avec structure en métal noir.
            </p>
          )}

        </div>

      </section>

      {/* Avis clients */}

      <section className="reviews-section">

        <h2>Avis clients</h2>

        <div className="reviews-grid">

          {reviews.map((review) => (

            <div
              key={review.name}
              className="review-card"
            >

              <div className="stars">★★★★★</div>

              <p>{review.text}</p>

              <strong>{review.name}</strong>

            </div>

          ))}

        </div>

      </section>

    </main>
  );
}
