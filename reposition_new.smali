.method private static repositionQuickBar()V
    .locals 14

    .line 396
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    if-eqz v0, :cond_f

    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->overlay:Landroid/widget/FrameLayout;

    if-nez v0, :cond_0

    goto/16 :goto_6

    .line 397
    :cond_0
    const/16 v1, 0x8

    .line 401
    :cond_1
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->overlay:Landroid/widget/FrameLayout;

    invoke-virtual {v0}, Landroid/widget/FrameLayout;->getWidth()I

    move-result v0

    sget-object v2, Lcom/tigeriq/v44/V44UiBridge;->overlay:Landroid/widget/FrameLayout;

    invoke-virtual {v2}, Landroid/widget/FrameLayout;->getHeight()I

    move-result v2

    .line 402
    if-lez v0, :cond_d

    if-gtz v2, :cond_2

    goto/16 :goto_4

    .line 409
    :cond_2
    const/4 v3, 0x0

    const/16 v4, 0xd2

    if-gt v0, v4, :cond_normal

    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    const/4 v4, 0x1

    invoke-virtual {v1, v4}, Landroid/widget/LinearLayout;->setOrientation(I)V

    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v1}, Landroid/widget/LinearLayout;->getLayoutParams()Landroid/view/ViewGroup;

    move-result-object v1

    check-cast v1, Landroid/widget/FrameLayout;

    const/16 v4, 0x53

    iput v4, v1, Landroid/widget/FrameLayout;->gravity:I

    iput v3, v1, Landroid/widget/FrameLayout;->leftMargin:I

    iput v3, v1, Landroid/widget/FrameLayout;->topMargin:I

    const/high16 v4, 0x42200000    # 40.0f

    invoke-static {v4}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v4

    iput v4, v1, Landroid/widget/FrameLayout;->width:I

    const/high16 v4, 0x43480000    # 200.0f

    invoke-static {v4}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v4

    iput v4, v1, Landroid/widget/FrameLayout;->height:I

    const/high16 v4, 0x42400000    # 48.0f

    invoke-static {v4}, Lcom/tigeriq/v44/V44UiBridge;->dp(F)I

    move-result v4

    iput v4, v1, Landroid/widget/FrameLayout;->bottomMargin:I

    sget-object v4, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v4, v1}, Landroid/widget/LinearLayout;->setLayoutParams(Landroid/view/ViewGroup;)V

    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v1, v3}, Landroid/widget/LinearLayout;->setVisibility(I)V

    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v1}, Landroid/widget/LinearLayout;->bringToFront()V

    return-void

    :cond_normal
    sget-object v4, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v4, v3}, Landroid/widget/LinearLayout;->setOrientation(I)V

    sget-object v3, Lcom/tigeriq/v44/V44UiBridge;->bottomBarRect:Landroid/graphics/Rect;

    .line 410
    sget-object v4, Lcom/tigeriq/v44/V44UiBridge;->startBtnRect:Landroid/graphics/Rect;

    .line 411
    int-to-float v5, v0

    const v6, 0x3c75c28f    # 0.015f

    mul-float/2addr v6, v5

    invoke-static {v6}, Ljava/lang/Math;->round(F)I

    move-result v6

    const/4 v7, 0x3

    invoke-static {v7, v6}, Ljava/lang/Math;->max(II)I

    move-result v6

    .line 412
    int-to-float v8, v2

    const/high16 v9, 0x3fa00000    # 1.25f

    mul-float/2addr v9, v8

    cmpl-float v9, v5, v9

    if-lez v9, :cond_3

    const v10, 0x3eae147b    # 0.34f

    mul-float/2addr v10, v5

    invoke-static {v10}, Ljava/lang/Math;->round(F)I

    move-result v10

    goto :goto_0

    :cond_3
    sub-int v10, v0, v6

    .line 413
    :goto_0
    const/16 v11, 0x64

    if-eqz v3, :cond_4

    invoke-virtual {v3}, Landroid/graphics/Rect;->width()I

    move-result v12

    if-le v12, v11, :cond_4

    iget v12, v3, Landroid/graphics/Rect;->left:I

    if-ltz v12, :cond_4

    iget v12, v3, Landroid/graphics/Rect;->right:I

    if-gt v12, v0, :cond_4

    .line 415
    iget v6, v3, Landroid/graphics/Rect;->left:I

    .line 416
    iget v10, v3, Landroid/graphics/Rect;->right:I

    goto :goto_1

    .line 417
    :cond_4
    if-eqz v4, :cond_5

    invoke-virtual {v4}, Landroid/graphics/Rect;->width()I

    move-result v12

    if-le v12, v11, :cond_5

    iget v11, v4, Landroid/graphics/Rect;->left:I

    if-ltz v11, :cond_5

    iget v11, v4, Landroid/graphics/Rect;->right:I

    if-gt v11, v0, :cond_5

    .line 419
    iget v6, v4, Landroid/graphics/Rect;->left:I

    invoke-virtual {v4}, Landroid/graphics/Rect;->width()I

    move-result v11

    int-to-float v11, v11

    const v12, 0x3cf5c28f    # 0.03f

    mul-float/2addr v11, v12

    invoke-static {v11}, Ljava/lang/Math;->round(F)I

    move-result v11

    sub-int/2addr v6, v11

    invoke-static {v7, v6}, Ljava/lang/Math;->max(II)I

    move-result v6

    .line 421
    iget v11, v4, Landroid/graphics/Rect;->right:I

    .line 422
    invoke-virtual {v4}, Landroid/graphics/Rect;->width()I

    move-result v12

    int-to-float v12, v12

    const/high16 v13, 0x3e800000    # 0.25f

    mul-float/2addr v12, v13

    invoke-static {v12}, Ljava/lang/Math;->round(F)I

    move-result v12

    add-int/2addr v11, v12

    .line 421
    invoke-static {v10, v11}, Ljava/lang/Math;->max(II)I

    move-result v10

    invoke-static {v0, v10}, Ljava/lang/Math;->min(II)I

    move-result v10

    .line 425
    :cond_5
    :goto_1
    if-lez v9, :cond_6

    const v0, 0x3ebd70a4    # 0.37f

    mul-float/2addr v5, v0

    invoke-static {v5}, Ljava/lang/Math;->round(F)I

    move-result v0

    add-int/2addr v0, v6

    invoke-static {v10, v0}, Ljava/lang/Math;->min(II)I

    move-result v10

    .line 426
    :cond_6
    sub-int/2addr v10, v6

    int-to-float v0, v10

    const v5, 0x3ccccccd    # 0.025f

    mul-float/2addr v0, v5

    invoke-static {v0}, Ljava/lang/Math;->round(F)I

    move-result v0

    invoke-static {v7, v0}, Ljava/lang/Math;->max(II)I

    move-result v0

    .line 427
    add-int/2addr v6, v0

    .line 428
    mul-int/lit8 v0, v0, 0x2

    sub-int/2addr v10, v0

    .line 429
    const v0, 0x3d7df3b6    # 0.062f

    mul-float/2addr v0, v8

    invoke-static {v0}, Ljava/lang/Math;->round(F)I

    move-result v0

    const/16 v5, 0x20

    invoke-static {v5, v0}, Ljava/lang/Math;->max(II)I

    move-result v0

    .line 431
    if-eqz v4, :cond_7

    if-eqz v3, :cond_7

    iget v5, v4, Landroid/graphics/Rect;->bottom:I

    iget v7, v3, Landroid/graphics/Rect;->top:I

    if-ge v5, v7, :cond_7

    iget v5, v3, Landroid/graphics/Rect;->top:I

    if-gt v5, v2, :cond_7

    iget v5, v3, Landroid/graphics/Rect;->top:I

    iget v7, v4, Landroid/graphics/Rect;->bottom:I

    sub-int/2addr v5, v7

    const/16 v7, 0x26

    if-lt v5, v7, :cond_7

    .line 434
    iget v3, v3, Landroid/graphics/Rect;->top:I

    iget v5, v4, Landroid/graphics/Rect;->bottom:I

    sub-int/2addr v3, v5

    .line 435
    add-int/lit8 v5, v3, -0xa

    const/16 v7, 0x1e

    invoke-static {v7, v5}, Ljava/lang/Math;->max(II)I

    move-result v5

    invoke-static {v0, v5}, Ljava/lang/Math;->min(II)I

    move-result v0

    .line 436
    iget v4, v4, Landroid/graphics/Rect;->bottom:I

    sub-int/2addr v3, v0

    div-int/lit8 v3, v3, 0x2

    add-int/2addr v4, v3

    .line 437
    goto :goto_2

    :cond_7
    if-eqz v3, :cond_8

    iget v4, v3, Landroid/graphics/Rect;->top:I

    const v5, 0x3f1eb852    # 0.62f

    mul-float/2addr v5, v8

    invoke-static {v5}, Ljava/lang/Math;->round(F)I

    move-result v5

    if-le v4, v5, :cond_8

    iget v4, v3, Landroid/graphics/Rect;->top:I

    if-gt v4, v2, :cond_8

    .line 439
    iget v3, v3, Landroid/graphics/Rect;->top:I

    sub-int/2addr v3, v0

    const v4, 0x3c449ba6    # 0.012f

    mul-float/2addr v8, v4

    invoke-static {v8}, Ljava/lang/Math;->round(F)I

    move-result v4

    const/4 v5, 0x5

    invoke-static {v5, v4}, Ljava/lang/Math;->max(II)I

    move-result v4

    sub-int v4, v3, v4

    goto :goto_2

    .line 441
    :cond_8
    const v3, 0x3f43d70a    # 0.765f

    mul-float/2addr v8, v3

    invoke-static {v8}, Ljava/lang/Math;->round(F)I

    move-result v4

    .line 443
    :goto_2
    sub-int/2addr v2, v0

    invoke-static {v4, v2}, Ljava/lang/Math;->min(II)I

    move-result v2

    const/4 v3, 0x0

    invoke-static {v3, v2}, Ljava/lang/Math;->max(II)I

    move-result v2

    .line 444
    const/16 v4, 0x8c

    if-lt v10, v4, :cond_c

    const/16 v4, 0x1c

    if-ge v0, v4, :cond_9

    goto :goto_3

    .line 448
    :cond_9
    sget-object v1, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v1}, Landroid/widget/LinearLayout;->getLayoutParams()Landroid/view/ViewGroup$LayoutParams;

    move-result-object v1

    check-cast v1, Landroid/widget/FrameLayout$LayoutParams;

    .line 449
    iget v4, v1, Landroid/widget/FrameLayout$LayoutParams;->gravity:I

    const/16 v5, 0x33

    if-ne v4, v5, :cond_a

    iget v4, v1, Landroid/widget/FrameLayout$LayoutParams;->leftMargin:I

    if-ne v4, v6, :cond_a

    iget v4, v1, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    if-ne v4, v2, :cond_a

    iget v4, v1, Landroid/widget/FrameLayout$LayoutParams;->width:I

    if-ne v4, v10, :cond_a

    iget v4, v1, Landroid/widget/FrameLayout$LayoutParams;->height:I

    if-eq v4, v0, :cond_b

    .line 451
    :cond_a
    iput v5, v1, Landroid/widget/FrameLayout$LayoutParams;->gravity:I

    .line 452
    iput v6, v1, Landroid/widget/FrameLayout$LayoutParams;->leftMargin:I

    .line 453
    iput v2, v1, Landroid/widget/FrameLayout$LayoutParams;->topMargin:I

    .line 454
    iput v10, v1, Landroid/widget/FrameLayout$LayoutParams;->width:I

    .line 455
    iput v0, v1, Landroid/widget/FrameLayout$LayoutParams;->height:I

    .line 456
    iput v3, v1, Landroid/widget/FrameLayout$LayoutParams;->bottomMargin:I

    .line 457
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0, v1}, Landroid/widget/LinearLayout;->setLayoutParams(Landroid/view/ViewGroup$LayoutParams;)V

    .line 459
    :cond_b
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0, v3}, Landroid/widget/LinearLayout;->setVisibility(I)V

    .line 460
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0}, Landroid/widget/LinearLayout;->bringToFront()V

    .line 461
    return-void

    .line 445
    :cond_c
    :goto_3
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0, v1}, Landroid/widget/LinearLayout;->setVisibility(I)V

    .line 446
    return-void

    .line 403
    :cond_d
    :goto_4
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0, v1}, Landroid/widget/LinearLayout;->setVisibility(I)V

    .line 404
    return-void

    .line 398
    :cond_e
    :goto_5
    sget-object v0, Lcom/tigeriq/v44/V44UiBridge;->quickBar:Landroid/widget/LinearLayout;

    invoke-virtual {v0, v1}, Landroid/widget/LinearLayout;->setVisibility(I)V

    .line 399
    return-void

    .line 396
    :cond_f
    :goto_6
    return-void
.end method